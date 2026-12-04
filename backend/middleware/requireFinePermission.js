/**
 * Phase 2: always-on fine-grained permission check via AuthorizationService.
 * Use after authenticateToken / coarse gates (e.g. isAdminOrHr).
 * Resolves from primaryRoleId or legacy role map — enforces HR least privilege
 * even when RBAC_ENFORCE=false.
 */

const AuthorizationService = require('../services/AuthorizationService');

function requireFinePermission(permissionKey, options = {}) {
    return async function requireFinePermissionMiddleware(req, res, next) {
        const userId = req.user?.userId || req.user?._id;
        if (!userId) {
            return res.status(401).json({ error: 'Authentication required.', code: 'NO_USER' });
        }
        try {
            await AuthorizationService.assert(userId, permissionKey, {
                auditDeny: options.auditDeny !== false,
                message: options.message,
            });
            return next();
        } catch (error) {
            const status = error.status || 403;
            return res.status(status).json({
                error: error.message || 'Access denied.',
                code: error.code || 'FORBIDDEN_PERMISSION',
                required: error.required || permissionKey,
            });
        }
    };
}

function requireAnyFinePermission(permissionKeys = [], options = {}) {
    return async function requireAnyFinePermissionMiddleware(req, res, next) {
        const userId = req.user?.userId || req.user?._id;
        if (!userId) {
            return res.status(401).json({ error: 'Authentication required.', code: 'NO_USER' });
        }
        try {
            const { permissions } = await AuthorizationService.getEffectivePermissions(userId);
            if (!AuthorizationService.canAny(permissions, permissionKeys)) {
                return res.status(403).json({
                    error: options.message || 'Access denied.',
                    code: 'FORBIDDEN_PERMISSION',
                    required: permissionKeys,
                });
            }
            return next();
        } catch (error) {
            const status = error.status || 503;
            return res.status(status).json({
                error: error.message || 'Authorization unavailable.',
                code: error.code || 'AUTHZ_UNAVAILABLE',
            });
        }
    };
}

module.exports = {
    requireFinePermission,
    requireAnyFinePermission,
};
