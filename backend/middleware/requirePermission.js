/**
 * Phase 1 permission middleware.
 *
 * Usage:
 *   requirePermission('leave.approve')
 *   requireAnyPermission(['leave.approve', 'leave.reject'])
 *
 * Behavior depends on RBAC_ENFORCE:
 *   false  — no-op (next()); legacy middleware remains source of truth
 *   shadow — evaluates permission + logs mismatch vs optional legacyHint; still next()
 *   true   — enforces permission (403/503)
 */

const AuthorizationService = require('../services/AuthorizationService');

function sendAuthzError(res, error) {
    const status = error.status || 403;
    return res.status(status).json({
        error: error.message || 'Access denied.',
        code: error.code || 'FORBIDDEN_PERMISSION',
        required: error.required,
    });
}

function requirePermission(permissionKey, options = {}) {
    return async function requirePermissionMiddleware(req, res, next) {
        const mode = AuthorizationService.getEnforceMode();
        const userId = req.user?.userId || req.user?._id;

        if (mode === 'false') {
            return next();
        }

        if (!userId) {
            return res.status(401).json({ error: 'Authentication required.', code: 'NO_USER' });
        }

        try {
            if (mode === 'true') {
                await AuthorizationService.assert(userId, permissionKey, {
                    auditDeny: options.auditDeny !== false,
                    message: options.message,
                });
                req.authz = req.authz || {};
                req.authz.checked = [...(req.authz.checked || []), permissionKey];
                return next();
            }

            // shadow
            const { permissions } = await AuthorizationService.getEffectivePermissions(userId);
            const rbacAllowed = AuthorizationService.can(permissions, permissionKey);
            if (typeof options.legacyAllowed === 'boolean') {
                await AuthorizationService.shadowCompare({
                    userId,
                    permissionKey,
                    legacyAllowed: options.legacyAllowed,
                    context: `${req.method} ${req.originalUrl || req.url}`,
                });
            } else if (!rbacAllowed) {
                // Soft signal when no legacy hint provided
                console.warn('[RBAC_SHADOW] Would deny', {
                    userId: String(userId),
                    permissionKey,
                    path: req.originalUrl || req.url,
                });
            }
            return next();
        } catch (error) {
            if (mode === 'true') {
                return sendAuthzError(res, error);
            }
            console.warn('[RBAC_SHADOW] evaluation error:', error.message);
            return next();
        }
    };
}

function requireAnyPermission(permissionKeys = [], options = {}) {
    return async function requireAnyPermissionMiddleware(req, res, next) {
        const mode = AuthorizationService.getEnforceMode();
        const userId = req.user?.userId || req.user?._id;

        if (mode === 'false') return next();
        if (!userId) {
            return res.status(401).json({ error: 'Authentication required.', code: 'NO_USER' });
        }

        try {
            const { permissions } = await AuthorizationService.getEffectivePermissions(userId);
            const allowed = AuthorizationService.canAny(permissions, permissionKeys);

            if (mode === 'true') {
                if (!allowed) {
                    const err = new AuthorizationService.ForbiddenError(
                        options.message || 'Access denied.',
                        'FORBIDDEN_PERMISSION',
                        { required: permissionKeys }
                    );
                    return sendAuthzError(res, err);
                }
                return next();
            }

            if (!allowed) {
                console.warn('[RBAC_SHADOW] Would deny anyOf', {
                    userId: String(userId),
                    permissionKeys,
                    path: req.originalUrl || req.url,
                });
            }
            return next();
        } catch (error) {
            if (mode === 'true') return sendAuthzError(res, error);
            console.warn('[RBAC_SHADOW] evaluation error:', error.message);
            return next();
        }
    };
}

module.exports = {
    requirePermission,
    requireAnyPermission,
};
