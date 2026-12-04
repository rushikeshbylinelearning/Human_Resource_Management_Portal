const {
    CATALOGUE_VERSION,
    ADMIN_PERMISSION_SET_VERSION,
    ALL_KEYS,
    getAdminBasePermissions,
    validateKeys,
    isValidPermissionKey,
    getPermission,
} = require('../permissionCatalogue');
const {
    SYSTEM_ROLE_TEMPLATES,
    HR_MANDATORY_PERMISSIONS,
    permissionsFromLegacyRole,
} = require('../roleTemplates');

describe('Phase 1 permission catalogue', () => {
    test('catalogue and admin set are versioned', () => {
        expect(CATALOGUE_VERSION).toBe(1);
        expect(ADMIN_PERMISSION_SET_VERSION).toBe(1);
    });

    test('all keys are unique', () => {
        expect(new Set(ALL_KEYS).size).toBe(ALL_KEYS.length);
    });

    test('Admin base is explicit subset, not silently empty', () => {
        const adminBase = getAdminBasePermissions();
        expect(adminBase.length).toBeGreaterThan(50);
        expect(adminBase).toContain('roles.permissions.manage');
        expect(adminBase).toContain('employee.role.assign.admin');
    });

    test('validateKeys rejects unknowns', () => {
        expect(validateKeys(['leave.approve']).ok).toBe(true);
        expect(validateKeys(['not.a.real.permission']).ok).toBe(false);
    });

    test('high-risk flags exist on sensitive keys', () => {
        expect(getPermission('leave.medical_cert.others.view').risk).toBe('critical');
        expect(getPermission('roles.permissions.manage').nonDelegatable).toBe(true);
    });
});

describe('Phase 1 role templates', () => {
    test('system templates validate against catalogue', () => {
        for (const template of Object.values(SYSTEM_ROLE_TEMPLATES)) {
            expect(validateKeys(template.permissions).ok).toBe(true);
        }
    });

    test('HR mandatory includes own attendance and excludes leave content edit', () => {
        expect(HR_MANDATORY_PERMISSIONS).toContain('attendance.clock.in');
        expect(HR_MANDATORY_PERMISSIONS).toContain('attendance.summary.others.view');
        expect(HR_MANDATORY_PERMISSIONS).toContain('leave.approve');
        expect(HR_MANDATORY_PERMISSIONS).not.toContain('leave.application.edit');
        expect(HR_MANDATORY_PERMISSIONS).not.toContain('attendance.summary.others.edit');
        expect(HR_MANDATORY_PERMISSIONS).not.toContain('employee.role.assign.admin');
        expect(HR_MANDATORY_PERMISSIONS).not.toContain('leave.medical_cert.others.view');
    });

    test('Operations has no leave permissions', () => {
        const ops = permissionsFromLegacyRole('Operations');
        expect(ops.has('attendance.clock.in')).toBe(true);
        expect(ops.has('leave.own.apply')).toBe(false);
        expect(ops.has('leave.section.access')).toBe(false);
    });

    test('legacy Admin maps to admin template with RBAC manage', () => {
        const admin = permissionsFromLegacyRole('Admin');
        expect(admin.has('roles.permissions.manage')).toBe(true);
        expect(admin.has('cif.export')).toBe(true);
    });

    test('isValidPermissionKey', () => {
        expect(isValidPermissionKey('employee.view')).toBe(true);
        expect(isValidPermissionKey('nope')).toBe(false);
    });
});
