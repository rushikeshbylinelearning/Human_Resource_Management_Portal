const { assertAttendanceActionAllowed, readFlag } = require('../featurePermissionGate');

describe('P0.5 assertAttendanceActionAllowed', () => {
    test('defaults allow clock-in when featurePermissions missing', () => {
        expect(assertAttendanceActionAllowed({}, 'clockIn').ok).toBe(true);
        expect(assertAttendanceActionAllowed({ featurePermissions: {} }, 'clockIn').ok).toBe(true);
    });

    test('blocks clock-in when canCheckIn is false', () => {
        const result = assertAttendanceActionAllowed(
            { featurePermissions: { canCheckIn: false } },
            'clockIn'
        );
        expect(result.ok).toBe(false);
        expect(result.status).toBe(403);
        expect(result.code).toBe('CHECK_IN_DISABLED');
    });

    test('blocks clock-out when canCheckOut is false', () => {
        const result = assertAttendanceActionAllowed(
            { featurePermissions: { canCheckOut: false } },
            'clockOut'
        );
        expect(result.ok).toBe(false);
        expect(result.code).toBe('CHECK_OUT_DISABLED');
    });

    test('blocks break start when breaks or canTakeBreak is false', () => {
        expect(
            assertAttendanceActionAllowed(
                { featurePermissions: { breaks: false, canTakeBreak: true } },
                'breakStart'
            ).ok
        ).toBe(false);
        expect(
            assertAttendanceActionAllowed(
                { featurePermissions: { breaks: true, canTakeBreak: false } },
                'breakEnd'
            ).ok
        ).toBe(false);
    });

    test('allows break when both break flags are true', () => {
        expect(
            assertAttendanceActionAllowed(
                { featurePermissions: { breaks: true, canTakeBreak: true } },
                'breakStart'
            ).ok
        ).toBe(true);
    });

    test('restricted users can be denied extra break requests', () => {
        const result = assertAttendanceActionAllowed(
            {
                featurePermissions: {
                    breaks: true,
                    canTakeBreak: true,
                    privilegeLevel: 'restricted',
                    restrictedFeatures: { canRequestExtraBreak: false },
                },
            },
            'requestExtraBreak'
        );
        expect(result.ok).toBe(false);
        expect(result.code).toBe('EXTRA_BREAK_DISABLED');
    });

    test('readFlag defaults to true', () => {
        expect(readFlag({}, 'canCheckIn', true)).toBe(true);
        expect(readFlag({ canCheckIn: false }, 'canCheckIn', true)).toBe(false);
    });

    test('missing user returns 404', () => {
        const result = assertAttendanceActionAllowed(null, 'clockIn');
        expect(result.ok).toBe(false);
        expect(result.status).toBe(404);
    });
});
