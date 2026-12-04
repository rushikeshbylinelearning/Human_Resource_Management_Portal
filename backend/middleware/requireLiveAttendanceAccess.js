const User = require('../models/User');
const AuthorizationService = require('../services/AuthorizationService');

/**
 * Live attendance board access.
 * Phase 2: allow anyone with attendance.live.view (including HR/Admin).
 * Legacy fallback: featurePermissions.canViewLiveAttendance for non-staff
 * when permission resolve falls back to templates without the flag.
 */
async function requireLiveAttendanceAccess(req, res, next) {
    try {
        if (!req.user?.userId) {
            return res.status(401).json({ error: 'Authentication required.' });
        }

        const userId = req.user.userId;

        try {
            await AuthorizationService.assert(userId, 'attendance.live.view');
            return next();
        } catch (rbacError) {
            // Fallback for users not yet backfilled / Employee with FP toggle only
            const dbUser = await User.findById(userId)
                .select('featurePermissions role isActive')
                .lean();

            if (!dbUser || dbUser.isActive === false) {
                return res.status(403).json({ error: 'Access denied.' });
            }

            if (dbUser.featurePermissions?.canViewLiveAttendance === true) {
                return next();
            }

            return res.status(rbacError.status || 403).json({
                error: rbacError.message || 'Access denied. Live attendance access is not enabled for your account.',
                code: rbacError.code || 'FORBIDDEN_PERMISSION',
            });
        }
    } catch (error) {
        console.error('[requireLiveAttendanceAccess] Error:', error.message);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}

module.exports = requireLiveAttendanceAccess;
