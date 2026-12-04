/**
 * Central AuthorizationService (Phase 1).
 *
 * RBAC_ENFORCE:
 *   false   — legacy AuthZ decides (default)
 *   shadow  — legacy decides; permission result logged for comparison
 *   true    — permission service is sole AuthZ
 *
 * Cache: in-process NodeCache keyed by userId+permissionVersion.
 * For multi-instance deploys set RBAC_PERM_CACHE_TTL_MS=0 (always DB) or add Redis later.
 */

const NodeCache = require('node-cache');
const User = require('../models/User');
const Role = require('../models/Role');
const {
    expandImplications,
    getNonDelegatableKeys,
    isValidPermissionKey,
    validateKeys,
} = require('../rbac/permissionCatalogue');
const {
    permissionsFromLegacyRole,
    LEGACY_ROLE_TO_SLUG,
    SLUG_TO_LEGACY_ROLE,
} = require('../rbac/roleTemplates');
const { recordAuthorizationAudit } = require('./AuthorizationAuditService');

const cacheTtlSeconds = (() => {
    const ms = Number(process.env.RBAC_PERM_CACHE_TTL_MS);
    if (Number.isFinite(ms) && ms <= 0) return 0;
    if (Number.isFinite(ms) && ms > 0) return Math.max(1, Math.round(ms / 1000));
    return 30; // default ≤ 60s stale window
})();

const permCache = cacheTtlSeconds > 0
    ? new NodeCache({ stdTTL: cacheTtlSeconds, checkperiod: Math.min(30, cacheTtlSeconds), useClones: false })
    : null;

class ForbiddenError extends Error {
    constructor(message, code = 'FORBIDDEN_PERMISSION', extra = {}) {
        super(message);
        this.name = 'ForbiddenError';
        this.status = 403;
        this.code = code;
        Object.assign(this, extra);
    }
}

class AuthzUnavailableError extends Error {
    constructor(message = 'Authorization service unavailable.') {
        super(message);
        this.name = 'AuthzUnavailableError';
        this.status = 503;
        this.code = 'AUTHZ_UNAVAILABLE';
    }
}

function getEnforceMode() {
    const raw = String(process.env.RBAC_ENFORCE || 'false').trim().toLowerCase();
    if (raw === 'true' || raw === '1' || raw === 'on') return 'true';
    if (raw === 'shadow') return 'shadow';
    return 'false';
}

function cacheKey(userId, permissionVersion) {
    return `rbac:perms:${userId}:${permissionVersion || 0}`;
}

function applyOverrides(baseSet, overrides = []) {
    const result = new Set(baseSet);
    for (const item of overrides) {
        if (!item?.key || !isValidPermissionKey(item.key)) continue;
        if (item.effect === 'allow') result.add(item.key);
        if (item.effect === 'deny') result.delete(item.key);
    }
    return expandImplications(result);
}

async function loadUserAuthzDoc(userId) {
    const user = await User.findById(userId)
        .select('role primaryRoleId permissionOverrides permissionVersion isActive')
        .lean();
    if (!user) return null;
    return user;
}

async function findActiveRoleBySlug(slug) {
    if (!slug) return null;
    return Role.findOne({ slug, isActive: { $ne: false } })
        .select('_id permissions isActive slug')
        .lean();
}

/**
 * Resolve permission bag for a user.
 * Prefer Role document (editable via Manage → Roles). If User.role (legacy string)
 * diverges from primaryRoleId's slug (common after role reassignment), use the
 * Role matching the legacy string so HR edits apply immediately.
 */
async function resolveRolePermissions(user) {
    const expectedSlug = LEGACY_ROLE_TO_SLUG[user.role] || null;

    if (user.primaryRoleId) {
        const role = await Role.findById(user.primaryRoleId).select('_id permissions isActive slug').lean();
        if (role && role.isActive !== false) {
            if (expectedSlug && role.slug !== expectedSlug) {
                const bySlug = await findActiveRoleBySlug(expectedSlug);
                if (bySlug) {
                    return {
                        permissions: new Set(bySlug.permissions || []),
                        source: 'role_slug_resync',
                        roleSlug: bySlug.slug,
                        healPrimaryRoleId: bySlug._id,
                    };
                }
            }
            return {
                permissions: new Set(role.permissions || []),
                source: 'primary_role',
                roleSlug: role.slug,
            };
        }
        // primaryRoleId missing/inactive — fall through
    }

    if (expectedSlug) {
        const bySlug = await findActiveRoleBySlug(expectedSlug);
        if (bySlug) {
            return {
                permissions: new Set(bySlug.permissions || []),
                source: 'role_slug',
                roleSlug: bySlug.slug,
                healPrimaryRoleId: user.primaryRoleId ? undefined : bySlug._id,
            };
        }
    }

    const legacySet = permissionsFromLegacyRole(user.role || 'Employee');
    return {
        permissions: legacySet,
        source: 'legacy_role_map',
        roleSlug: expectedSlug || 'employee',
    };
}

async function resolvePrimaryRoleIdForLegacyRole(legacyRole) {
    const slug = LEGACY_ROLE_TO_SLUG[legacyRole];
    if (!slug) return null;
    const role = await findActiveRoleBySlug(slug);
    return role?._id || null;
}

/**
 * @returns {Promise<{ permissions: Set<string>, permissionVersion: number, source: string, roleSlug: string|null }>}
 */
async function getEffectivePermissions(userId) {
    if (!userId) {
        throw new AuthzUnavailableError('Missing user id for permission resolution.');
    }

    try {
        const user = await loadUserAuthzDoc(userId);
        if (!user) {
            throw new ForbiddenError('User not found.', 'USER_NOT_FOUND');
        }
        if (user.isActive === false) {
            throw new ForbiddenError('User account is inactive.', 'USER_INACTIVE');
        }

        const version = user.permissionVersion || 0;
        const key = cacheKey(userId, version);
        if (permCache) {
            const cached = permCache.get(key);
            if (cached) {
                return {
                    permissions: new Set(cached.permissions),
                    permissionVersion: version,
                    source: cached.source,
                    roleSlug: cached.roleSlug,
                };
            }
        }

        const resolved = await resolveRolePermissions(user);
        const { permissions: base, source, roleSlug, healPrimaryRoleId } = resolved;
        const effective = applyOverrides(base, user.permissionOverrides || []);
        const payload = {
            permissions: [...effective],
            source,
            roleSlug,
        };
        if (permCache) {
            permCache.set(key, payload);
        }

        // Heal stale primaryRoleId after role reassignment (e.g. Employee → HR)
        if (healPrimaryRoleId) {
            User.updateOne(
                { _id: userId },
                { $set: { primaryRoleId: healPrimaryRoleId }, $inc: { permissionVersion: 1 } }
            )
                .then(() => invalidateUserPermissions(userId))
                .catch((err) => console.warn('[AuthorizationService] primaryRoleId heal failed:', err.message));
        }

        return {
            permissions: effective,
            permissionVersion: version,
            source,
            roleSlug,
        };
    } catch (error) {
        if (error instanceof ForbiddenError || error instanceof AuthzUnavailableError) {
            throw error;
        }
        console.error('[AuthorizationService] resolve failed:', error.message);
        throw new AuthzUnavailableError();
    }
}

function can(effectiveSet, permissionKey) {
    if (!permissionKey || !isValidPermissionKey(permissionKey)) return false;
    return effectiveSet instanceof Set
        ? effectiveSet.has(permissionKey)
        : Array.isArray(effectiveSet) && effectiveSet.includes(permissionKey);
}

function canAny(effectiveSet, keys = []) {
    return keys.some((key) => can(effectiveSet, key));
}

function canAll(effectiveSet, keys = []) {
    return keys.every((key) => can(effectiveSet, key));
}

async function assert(userId, permissionKey, opts = {}) {
    const { permissions } = await getEffectivePermissions(userId);
    if (!can(permissions, permissionKey)) {
        if (opts.auditDeny) {
            recordAuthorizationAudit({
                actorId: userId,
                action: 'AUTHZ_DENIED',
                permissionKeys: [permissionKey],
                metadata: { required: permissionKey },
            }).catch(() => {});
        }
        throw new ForbiddenError(
            opts.message || 'Access denied.',
            'FORBIDDEN_PERMISSION',
            { required: permissionKey }
        );
    }
    return true;
}

async function assertSelfOr(userId, resourceOwnerId, othersPermissionKey) {
    if (String(userId) === String(resourceOwnerId)) return true;
    return assert(userId, othersPermissionKey);
}

function getDelegatablePermissions(effectiveSet) {
    const nonDelegatable = new Set(getNonDelegatableKeys());
    const out = new Set();
    for (const key of effectiveSet) {
        if (!nonDelegatable.has(key)) out.add(key);
    }
    return out;
}

function assertRolePayloadDelegatable(actorEffectiveSet, permissionKeys) {
    const { ok, invalid } = validateKeys(permissionKeys);
    if (!ok) {
        throw new ForbiddenError(
            `Unknown permission keys: ${invalid.join(', ')}`,
            'INVALID_PERMISSION_KEYS',
            { invalid }
        );
    }
    const delegatable = getDelegatablePermissions(actorEffectiveSet);
    const excess = permissionKeys.filter((key) => !delegatable.has(key));
    if (excess.length) {
        throw new ForbiddenError(
            'Cannot assign permissions outside your delegation authority.',
            'DELEGATION_DENIED',
            { excess }
        );
    }
    return true;
}

async function assertAssignableRole(actorUserId, targetRoleSlug) {
    const { permissions: actorPerms } = await getEffectivePermissions(actorUserId);
    const role = await Role.findOne({ slug: targetRoleSlug, isActive: true }).lean();
    if (!role) {
        throw new ForbiddenError('Role not found.', 'ROLE_NOT_FOUND');
    }

    if (role.slug === 'admin') {
        if (!can(actorPerms, 'employee.role.assign.admin')) {
            throw new ForbiddenError(
                'Only users with Admin-assign permission can assign the Admin role.',
                'ADMIN_ASSIGN_DENIED'
            );
        }
        return true;
    }

    if (!can(actorPerms, 'employee.role.assign') && !can(actorPerms, 'employee.role.assign.admin')) {
        throw new ForbiddenError('You cannot assign roles.', 'ROLE_ASSIGN_DENIED');
    }

    assertRolePayloadDelegatable(actorPerms, role.permissions || []);
    return true;
}

async function bumpPermissionVersion(userId) {
    const updated = await User.findByIdAndUpdate(
        userId,
        { $inc: { permissionVersion: 1 } },
        { new: true }
    ).select('permissionVersion').lean();
    invalidateUserPermissions(userId);
    return updated?.permissionVersion || 0;
}

function invalidateUserPermissions(userId) {
    if (!permCache || !userId) return;
    const prefix = `rbac:perms:${userId}:`;
    for (const key of permCache.keys()) {
        if (String(key).startsWith(prefix)) permCache.del(key);
    }
}

function invalidateAllPermissionCaches() {
    if (!permCache) return;
    permCache.flushAll();
}

/**
 * After a Role bag changes: bump versions for holders, clear caches, notify sockets.
 */
async function notifyRolePermissionsChanged(roleId, { message } = {}) {
    if (!roleId) return { matched: 0 };
    const result = await User.updateMany(
        { primaryRoleId: roleId },
        { $inc: { permissionVersion: 1 } }
    );
    invalidateAllPermissionCaches();

    try {
        const { getIO } = require('../socketManager');
        const io = getIO();
        if (io) {
            io.emit('permissions_updated', {
                roleId: String(roleId),
                message: message || 'Your role permissions were updated. Refreshing access…',
                timestamp: new Date().toISOString(),
            });
        }
    } catch (err) {
        console.warn('[AuthorizationService] permissions_updated emit failed:', err.message);
    }

    return { matched: result.modifiedCount || result.nModified || 0 };
}

/**
 * Shadow-mode comparison helper. Does not change the HTTP decision.
 */
async function shadowCompare({ userId, permissionKey, legacyAllowed, context = '' }) {
    if (getEnforceMode() !== 'shadow') return null;
    try {
        const { permissions, source } = await getEffectivePermissions(userId);
        const rbacAllowed = can(permissions, permissionKey);
        if (Boolean(legacyAllowed) !== Boolean(rbacAllowed)) {
            console.warn('[RBAC_SHADOW_MISMATCH]', {
                userId: String(userId),
                permissionKey,
                legacyAllowed: Boolean(legacyAllowed),
                rbacAllowed,
                source,
                context,
            });
            recordAuthorizationAudit({
                actorId: userId,
                action: 'RBAC_SHADOW_MISMATCH',
                permissionKeys: [permissionKey],
                metadata: {
                    legacyAllowed: Boolean(legacyAllowed),
                    rbacAllowed,
                    source,
                    context,
                },
            }).catch(() => {});
        }
        return { legacyAllowed: Boolean(legacyAllowed), rbacAllowed, source };
    } catch (error) {
        console.warn('[RBAC_SHADOW_ERROR]', error.message);
        return null;
    }
}

async function getPermissionsForMePayload(userId) {
    const result = await getEffectivePermissions(userId);
    return {
        permissions: [...result.permissions].sort(),
        permissionVersion: result.permissionVersion,
        primaryRoleSlug: result.roleSlug,
        permissionSource: result.source,
    };
}

module.exports = {
    ForbiddenError,
    AuthzUnavailableError,
    getEnforceMode,
    getEffectivePermissions,
    can,
    canAny,
    canAll,
    assert,
    assertSelfOr,
    getDelegatablePermissions,
    assertRolePayloadDelegatable,
    assertAssignableRole,
    bumpPermissionVersion,
    invalidateUserPermissions,
    invalidateAllPermissionCaches,
    notifyRolePermissionsChanged,
    resolvePrimaryRoleIdForLegacyRole,
    shadowCompare,
    getPermissionsForMePayload,
    permissionsFromLegacyRole,
    LEGACY_ROLE_TO_SLUG,
    SLUG_TO_LEGACY_ROLE,
};
