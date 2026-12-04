// backend/middleware/requireAdminOrHr.js
// Shared Admin/HR role-check middleware (legacy).
// Phase 1: honors RBAC_ENFORCE false|shadow|true via AuthorizationService.
// Requires authenticateToken (or equivalent) to have populated req.user.

const User = require('../models/User');
const AuthorizationService = require('../services/AuthorizationService');

/** Permissions that historically corresponded to Admin|HR staff access. */
const LEGACY_ADMIN_HR_HINT_PERMISSIONS = [
    'employee.view',
    'leave.org.view',
    'attendance.summary.others.view',
    'probation.view',
    'attendance.admin.dashboard.view',
];

const isAdminOrHr = async (req, res, next) => {
    if (!req.user) {
        console.error('[isAdminOrHr] req.user is missing - authentication may have failed');
        return res.status(401).json({ error: 'Authentication required. Please log in again.' });
    }

    let userRole = req.user.role;

    if (!userRole && req.user.userId) {
        try {
            const dbUser = await User.findById(req.user.userId).select('role').lean();
            if (dbUser && dbUser.role) {
                userRole = dbUser.role;
                req.user.role = userRole;
            }
        } catch (error) {
            console.error('[isAdminOrHr] Error fetching user role from database:', error);
        }
    }

    const mode = AuthorizationService.getEnforceMode();
    const userId = req.user.userId || req.user._id;

    const legacyAllowed = Boolean(userRole && ['Admin', 'HR'].includes(String(userRole).trim()));

    if (mode === 'true') {
        try {
            if (!userId) {
                return res.status(401).json({ error: 'Authentication required. Please log in again.' });
            }
            const { permissions } = await AuthorizationService.getEffectivePermissions(userId);
            const allowed = AuthorizationService.canAny(permissions, LEGACY_ADMIN_HR_HINT_PERMISSIONS);
            if (!allowed) {
                return res.status(403).json({
                    error: 'Access forbidden: insufficient permissions.',
                    code: 'FORBIDDEN_PERMISSION',
                    required: LEGACY_ADMIN_HR_HINT_PERMISSIONS,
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
    }

    if (mode === 'shadow' && userId) {
        AuthorizationService.shadowCompare({
            userId,
            permissionKey: 'employee.view',
            legacyAllowed,
            context: `requireAdminOrHr ${req.method} ${req.originalUrl || req.url}`,
        }).catch(() => {});
    }

    if (!userRole) {
        console.error('[isAdminOrHr] req.user.role is missing for user:', req.user.userId || req.user.email);
        return res.status(403).json({ error: 'User role not found. Please contact administrator.' });
    }

    const normalizedRole = String(userRole).trim();
    if (!['Admin', 'HR'].includes(normalizedRole)) {
        console.warn('[isAdminOrHr] Access denied - User role:', normalizedRole, 'User ID:', req.user.userId || req.user.email);
        return res.status(403).json({ error: 'Access forbidden: Requires Admin or HR role.' });
    }

    next();
};

module.exports = isAdminOrHr;
