const {
    requiredPermissionsForEmployeeUpdate,
    findDeniedEmployeeFields,
} = require('../employeeFieldPermissions');
const { permissionsFromLegacyRole } = require('../roleTemplates');

describe('Phase 2 employeeFieldPermissions', () => {
    test('maps body fields to permission keys', () => {
        const keys = requiredPermissionsForEmployeeUpdate({
            fullName: 'A',
            password: 'secret',
            isActive: false,
            leaveBalances: { sick: 1 },
        });
        expect(keys).toEqual(expect.arrayContaining([
            'employee.profile.update',
            'employee.password.reset',
            'employee.deactivate',
            'employee.leave_balances.update',
        ]));
    });

    test('HR template is denied password, identity, delete-related fields', () => {
        const hr = permissionsFromLegacyRole('HR');
        const denied = findDeniedEmployeeFields(hr, {
            fullName: 'Ok',
            password: 'x',
            identityDetails: { pan: '1' },
            leaveBalances: { sick: 2 },
            role: 'Admin',
        });
        const deniedPerms = denied.map((d) => d.permission);
        expect(deniedPerms).toContain('employee.password.reset');
        expect(deniedPerms).toContain('employee.identity.update');
        expect(deniedPerms).toContain('employee.leave_balances.update');
        expect(deniedPerms).toContain('employee.role.assign.admin');
        expect(denied.find((d) => d.field === 'fullName')).toBeUndefined();
    });

    test('Admin template allows sensitive fields', () => {
        const admin = permissionsFromLegacyRole('Admin');
        const denied = findDeniedEmployeeFields(admin, {
            password: 'x',
            identityDetails: {},
            role: 'Admin',
            leaveBalances: { sick: 1 },
        });
        expect(denied).toEqual([]);
    });
});
