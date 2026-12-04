/**
 * Phase 0: server-side enforcement of attendance/break featurePermissions.
 * Defaults match User schema (true when unset). No role-name bypass for these self-service flags.
 */

function readFlag(featurePermissions, key, defaultValue = true) {
    if (!featurePermissions || featurePermissions[key] === undefined || featurePermissions[key] === null) {
        return defaultValue;
    }
    return featurePermissions[key] === true;
}

/**
 * @param {object|null|undefined} user - User document (or lean object) with featurePermissions
 * @param {'clockIn'|'clockOut'|'breakStart'|'breakEnd'|'requestExtraBreak'} action
 * @returns {{ ok: true } | { ok: false, status: number, error: string, code: string }}
 */
function assertAttendanceActionAllowed(user, action) {
    if (!user) {
        return {
            ok: false,
            status: 404,
            error: 'User not found.',
            code: 'USER_NOT_FOUND',
        };
    }

    const fp = user.featurePermissions || {};

    switch (action) {
        case 'clockIn':
            if (!readFlag(fp, 'canCheckIn', true)) {
                return {
                    ok: false,
                    status: 403,
                    error: 'Check-in is disabled for your account.',
                    code: 'CHECK_IN_DISABLED',
                };
            }
            return { ok: true };

        case 'clockOut':
            if (!readFlag(fp, 'canCheckOut', true)) {
                return {
                    ok: false,
                    status: 403,
                    error: 'Check-out is disabled for your account.',
                    code: 'CHECK_OUT_DISABLED',
                };
            }
            return { ok: true };

        case 'breakStart':
        case 'breakEnd':
            if (!readFlag(fp, 'breaks', true) || !readFlag(fp, 'canTakeBreak', true)) {
                return {
                    ok: false,
                    status: 403,
                    error: 'Breaks are disabled for your account.',
                    code: 'BREAKS_DISABLED',
                };
            }
            return { ok: true };

        case 'requestExtraBreak': {
            if (!readFlag(fp, 'breaks', true) || !readFlag(fp, 'canTakeBreak', true)) {
                return {
                    ok: false,
                    status: 403,
                    error: 'Breaks are disabled for your account.',
                    code: 'BREAKS_DISABLED',
                };
            }
            if (fp.privilegeLevel === 'restricted') {
                const allowed = fp.restrictedFeatures?.canRequestExtraBreak !== false;
                if (!allowed) {
                    return {
                        ok: false,
                        status: 403,
                        error: 'Extra break requests are disabled for your account.',
                        code: 'EXTRA_BREAK_DISABLED',
                    };
                }
            }
            return { ok: true };
        }

        default:
            return {
                ok: false,
                status: 500,
                error: 'Unknown attendance action.',
                code: 'UNKNOWN_ACTION',
            };
    }
}

module.exports = {
    readFlag,
    assertAttendanceActionAllowed,
};
