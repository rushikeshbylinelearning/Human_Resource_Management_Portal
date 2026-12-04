/**
 * Phase 2 dual-run helper: legacy boolean vs permission key(s).
 *
 * RBAC_ENFORCE=false  → legacyAllowed wins
 * RBAC_ENFORCE=shadow → legacyAllowed wins; log mismatch
 * RBAC_ENFORCE=true   → permission check wins (fail closed)
 */

const AuthorizationService = require('../services/AuthorizationService');

/**
 * @param {object} opts
 * @param {string} opts.userId
 * @param {boolean} opts.legacyAllowed
 * @param {string|string[]} opts.permission - one key or anyOf list
 * @param {string} [opts.context]
 * @returns {Promise<{ allowed: boolean, mode: string, reason: string }>}
 */
async function evaluateAccess({ userId, legacyAllowed, permission, context = '' }) {
    const mode = AuthorizationService.getEnforceMode();
    const keys = Array.isArray(permission) ? permission : [permission];

    if (mode === 'false') {
        return { allowed: Boolean(legacyAllowed), mode, reason: 'legacy' };
    }

    let rbacAllowed = false;
    let rbacError = null;
    try {
        const { permissions } = await AuthorizationService.getEffectivePermissions(userId);
        rbacAllowed = AuthorizationService.canAny(permissions, keys);
    } catch (error) {
        rbacError = error;
        if (mode === 'true') {
            throw error;
        }
    }

    if (mode === 'shadow') {
        await AuthorizationService.shadowCompare({
            userId,
            permissionKey: keys[0],
            legacyAllowed: Boolean(legacyAllowed),
            context,
        });
        return { allowed: Boolean(legacyAllowed), mode, reason: 'legacy_shadow', rbacAllowed };
    }

    // enforce true
    if (rbacError) throw rbacError;
    return { allowed: rbacAllowed, mode, reason: 'rbac' };
}

/**
 * Express-friendly: returns 403 response payload or null if allowed.
 */
async function denyUnlessAllowed(res, opts) {
    try {
        const result = await evaluateAccess(opts);
        if (result.allowed) return null;
        const keys = Array.isArray(opts.permission) ? opts.permission : [opts.permission];
        return res.status(403).json({
            error: opts.message || 'Access denied.',
            code: 'FORBIDDEN_PERMISSION',
            required: keys,
        });
    } catch (error) {
        const status = error.status || 503;
        return res.status(status).json({
            error: error.message || 'Authorization unavailable.',
            code: error.code || 'AUTHZ_UNAVAILABLE',
            required: error.required,
        });
    }
}

function isLegacyAdminOrHr(role) {
    return ['Admin', 'HR'].includes(String(role || '').trim());
}

module.exports = {
    evaluateAccess,
    denyUnlessAllowed,
    isLegacyAdminOrHr,
};
