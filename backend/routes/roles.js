/**
 * Phase 4: Roles catalogue API (read + permission update for system/custom roles).
 */
const express = require('express');
const router = express.Router();
const authenticateToken = require('../middleware/authenticateToken');
const { requireFinePermission } = require('../middleware/requireFinePermission');
const Role = require('../models/Role');
const User = require('../models/User');
const {
    ALL_KEYS,
    getPermission,
    CATALOGUE_VERSION,
    ADMIN_PERMISSION_SET_VERSION,
    validateKeys,
} = require('../rbac/permissionCatalogue');
const AuthorizationService = require('../services/AuthorizationService');
const { recordAuthorizationAudit } = require('../services/AuthorizationAuditService');

router.use(authenticateToken);

router.get(
    '/catalogue',
    requireFinePermission('roles.view'),
    (req, res) => {
        const entries = ALL_KEYS.map((key) => {
            const meta = getPermission(key);
            return {
                key,
                module: meta.module,
                label: meta.label,
                description: meta.description,
                risk: meta.risk,
                reviewRequired: meta.reviewRequired,
                nonDelegatable: meta.nonDelegatable,
            };
        });
        res.json({
            catalogueVersion: CATALOGUE_VERSION,
            adminPermissionSetVersion: ADMIN_PERMISSION_SET_VERSION,
            permissions: entries,
        });
    }
);

router.get(
    '/',
    requireFinePermission('roles.view'),
    async (req, res) => {
        try {
            const roles = await Role.find({}).sort({ isSystem: -1, name: 1 }).lean();
            res.json({
                roles: roles.map((r) => ({
                    id: r._id,
                    slug: r.slug,
                    name: r.name,
                    description: r.description,
                    isSystem: r.isSystem,
                    protectFromLockout: r.protectFromLockout,
                    permissions: r.permissions || [],
                    adminPermissionSetVersion: r.adminPermissionSetVersion,
                    updatedAt: r.updatedAt,
                    family: String(r.slug || '').startsWith('intern') ? 'intern' : (r.slug || 'other'),
                })),
            });
        } catch (error) {
            console.error('[roles] list failed:', error.message);
            res.status(500).json({ error: 'Failed to list roles.' });
        }
    }
);

router.put(
    '/:id/permissions',
    requireFinePermission('roles.permissions.manage'),
    async (req, res) => {
        try {
            const role = await Role.findById(req.params.id);
            if (!role) {
                return res.status(404).json({ error: 'Role not found.' });
            }
            const next = Array.isArray(req.body?.permissions) ? req.body.permissions : null;
            if (!next) {
                return res.status(400).json({ error: 'permissions array required.' });
            }
            const { ok, invalid } = validateKeys(next);
            if (!ok) {
                return res.status(400).json({ error: 'Invalid permission keys.', invalid });
            }
            if (role.protectFromLockout && next.length === 0) {
                return res.status(400).json({ error: 'Cannot clear all permissions on a protected role.' });
            }

            const actorId = req.user.userId || req.user._id;
            const { permissions: actorPerms } = await AuthorizationService.getEffectivePermissions(actorId);
            try {
                AuthorizationService.assertRolePayloadDelegatable(actorPerms, next);
            } catch (err) {
                return res.status(err.status || 403).json({
                    error: err.message || 'Delegation denied.',
                    code: err.code || 'DELEGATION_DENIED',
                    excess: err.excess,
                });
            }

            const before = [...(role.permissions || [])];
            role.permissions = next;
            role.updatedBy = actorId;
            await role.save();

            await recordAuthorizationAudit({
                actorId,
                actorEmail: req.user.email || '',
                action: 'role.permissions.update',
                targetType: 'Role',
                targetId: role._id,
                before: { permissions: before },
                after: { permissions: next },
                permissionKeys: next,
            }).catch(() => {});

            // Invalidate holders so /auth/me + requireFinePermission see new bag immediately
            const notify = await AuthorizationService.notifyRolePermissionsChanged(role._id, {
                message: `${role.name} role permissions were updated. Refreshing your access…`,
            });

            // Also heal users whose legacy role string matches this slug but primaryRoleId is stale
            const legacyRole = AuthorizationService.SLUG_TO_LEGACY_ROLE[role.slug];
            if (legacyRole) {
                await User.updateMany(
                    { role: legacyRole, primaryRoleId: { $ne: role._id } },
                    { $set: { primaryRoleId: role._id }, $inc: { permissionVersion: 1 } }
                );
                AuthorizationService.invalidateAllPermissionCaches();
            }

            res.json({
                id: role._id,
                slug: role.slug,
                permissions: role.permissions,
                holdersNotified: notify.matched,
            });
        } catch (error) {
            console.error('[roles] update permissions failed:', error.message);
            res.status(500).json({ error: 'Failed to update role permissions.' });
        }
    }
);

module.exports = router;
