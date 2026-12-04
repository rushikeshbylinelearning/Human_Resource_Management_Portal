/**
 * Phase 1 AuthorizationService unit tests (mocked User/Role).
 */

jest.mock('../../models/User');
jest.mock('../../models/Role');
jest.mock('../AuthorizationAuditService', () => ({
    recordAuthorizationAudit: jest.fn().mockResolvedValue(null),
}));

const User = require('../../models/User');
const Role = require('../../models/Role');
const AuthorizationService = require('../AuthorizationService');
const { HR_MANDATORY_PERMISSIONS } = require('../../rbac/roleTemplates');

describe('Phase 1 AuthorizationService', () => {
    const originalEnforce = process.env.RBAC_ENFORCE;

    afterEach(() => {
        process.env.RBAC_ENFORCE = originalEnforce;
        jest.clearAllMocks();
        AuthorizationService.invalidateUserPermissions('user-1');
    });

    test('getEnforceMode defaults to false', () => {
        delete process.env.RBAC_ENFORCE;
        expect(AuthorizationService.getEnforceMode()).toBe('false');
        process.env.RBAC_ENFORCE = 'shadow';
        expect(AuthorizationService.getEnforceMode()).toBe('shadow');
        process.env.RBAC_ENFORCE = 'true';
        expect(AuthorizationService.getEnforceMode()).toBe('true');
    });

    const mockNoRoleBySlug = () => {
        Role.findOne.mockReturnValue({
            select: () => ({
                lean: async () => null,
            }),
        });
    };

    test('resolves from legacy role map when primaryRoleId missing and no Role doc', async () => {
        mockNoRoleBySlug();
        User.findById.mockReturnValue({
            select: () => ({
                lean: async () => ({
                    _id: 'user-1',
                    role: 'HR',
                    primaryRoleId: null,
                    permissionOverrides: [],
                    permissionVersion: 0,
                    isActive: true,
                }),
            }),
        });

        const result = await AuthorizationService.getEffectivePermissions('user-1');
        expect(result.source).toBe('legacy_role_map');
        expect(result.roleSlug).toBe('hr');
        expect(result.permissions.has('leave.approve')).toBe(true);
        expect(result.permissions.has('leave.application.edit')).toBe(false);
        expect(HR_MANDATORY_PERMISSIONS.every((k) => result.permissions.has(k))).toBe(true);
    });

    test('deny override removes permission', async () => {
        mockNoRoleBySlug();
        User.findById.mockReturnValue({
            select: () => ({
                lean: async () => ({
                    _id: 'user-1',
                    role: 'HR',
                    primaryRoleId: null,
                    permissionOverrides: [{ key: 'leave.approve', effect: 'deny' }],
                    permissionVersion: 1,
                    isActive: true,
                }),
            }),
        });

        const result = await AuthorizationService.getEffectivePermissions('user-1');
        expect(result.permissions.has('leave.approve')).toBe(false);
        expect(result.permissions.has('leave.reject')).toBe(true);
    });

    test('allow override grants extra permission', async () => {
        mockNoRoleBySlug();
        User.findById.mockReturnValue({
            select: () => ({
                lean: async () => ({
                    _id: 'user-1',
                    role: 'Employee',
                    primaryRoleId: null,
                    permissionOverrides: [{ key: 'attendance.live.view', effect: 'allow' }],
                    permissionVersion: 2,
                    isActive: true,
                }),
            }),
        });

        const result = await AuthorizationService.getEffectivePermissions('user-1');
        expect(result.permissions.has('attendance.live.view')).toBe(true);
        expect(result.permissions.has('leave.approve')).toBe(false);
    });

    test('resolves from primaryRoleId when present and matches legacy role', async () => {
        User.findById.mockReturnValue({
            select: () => ({
                lean: async () => ({
                    _id: 'user-1',
                    role: 'Operations',
                    primaryRoleId: 'role-ops',
                    permissionOverrides: [],
                    permissionVersion: 0,
                    isActive: true,
                }),
            }),
        });
        Role.findById.mockReturnValue({
            select: () => ({
                lean: async () => ({
                    _id: 'role-ops',
                    slug: 'operations',
                    isActive: true,
                    permissions: ['attendance.clock.in', 'attendance.summary.own.view'],
                }),
            }),
        });

        const result = await AuthorizationService.getEffectivePermissions('user-1');
        expect(result.source).toBe('primary_role');
        expect(result.roleSlug).toBe('operations');
        expect(result.permissions.has('attendance.clock.in')).toBe(true);
        expect(result.permissions.has('leave.own.apply')).toBe(false);
    });

    test('resyncs when primaryRoleId slug diverges from User.role', async () => {
        User.findById.mockReturnValue({
            select: () => ({
                lean: async () => ({
                    _id: 'user-1',
                    role: 'HR',
                    primaryRoleId: 'role-employee',
                    permissionOverrides: [],
                    permissionVersion: 0,
                    isActive: true,
                }),
            }),
        });
        Role.findById.mockReturnValue({
            select: () => ({
                lean: async () => ({
                    _id: 'role-employee',
                    slug: 'employee',
                    isActive: true,
                    permissions: ['attendance.clock.in'],
                }),
            }),
        });
        Role.findOne.mockReturnValue({
            select: () => ({
                lean: async () => ({
                    _id: 'role-hr',
                    slug: 'hr',
                    isActive: true,
                    permissions: ['leave.approve', 'employee.view', 'attendance.clock.in'],
                }),
            }),
        });
        User.updateOne = jest.fn().mockReturnValue({ then: (fn) => Promise.resolve(fn()).catch(() => {}) });

        const result = await AuthorizationService.getEffectivePermissions('user-1');
        expect(result.source).toBe('role_slug_resync');
        expect(result.roleSlug).toBe('hr');
        expect(result.permissions.has('leave.approve')).toBe(true);
        expect(result.permissions.has('employee.view')).toBe(true);
    });

    test('assert throws ForbiddenError when missing permission', async () => {
        mockNoRoleBySlug();
        User.findById.mockReturnValue({
            select: () => ({
                lean: async () => ({
                    _id: 'user-1',
                    role: 'Employee',
                    primaryRoleId: null,
                    permissionOverrides: [],
                    permissionVersion: 0,
                    isActive: true,
                }),
            }),
        });

        await expect(AuthorizationService.assert('user-1', 'leave.approve')).rejects.toMatchObject({
            name: 'ForbiddenError',
            status: 403,
            code: 'FORBIDDEN_PERMISSION',
        });
    });

    test('delegation rejects non-delegatable keys', async () => {
        const actorSet = new Set(['roles.update', 'employee.view']);
        expect(() =>
            AuthorizationService.assertRolePayloadDelegatable(actorSet, ['roles.permissions.manage'])
        ).toThrow(/delegation/i);
    });

    test('assert succeeds for Admin template permission', async () => {
        mockNoRoleBySlug();
        User.findById.mockReturnValue({
            select: () => ({
                lean: async () => ({
                    _id: 'user-1',
                    role: 'Admin',
                    primaryRoleId: null,
                    permissionOverrides: [],
                    permissionVersion: 0,
                    isActive: true,
                }),
            }),
        });
        await expect(AuthorizationService.assert('user-1', 'roles.view')).resolves.toBe(true);
    });
});
