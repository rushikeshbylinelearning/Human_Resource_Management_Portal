const { assertCanAssignRole, ALLOWED_ROLES } = require('../roleAssignmentGuard');

describe('P0.4 assertCanAssignRole', () => {
    test('allows omitting role', () => {
        expect(assertCanAssignRole('HR', undefined).ok).toBe(true);
        expect(assertCanAssignRole('HR', null).ok).toBe(true);
        expect(assertCanAssignRole('HR', '').ok).toBe(true);
    });

    test('rejects unknown roles', () => {
        const result = assertCanAssignRole('Admin', 'Manager');
        expect(result.ok).toBe(false);
        expect(result.status).toBe(400);
    });

    test('HR cannot assign Admin', () => {
        const result = assertCanAssignRole('HR', 'Admin');
        expect(result.ok).toBe(false);
        expect(result.status).toBe(403);
        expect(result.error).toMatch(/Only Admin/i);
    });

    test('Employee cannot assign Admin', () => {
        expect(assertCanAssignRole('Employee', 'Admin').ok).toBe(false);
    });

    test('Admin can assign Admin', () => {
        expect(assertCanAssignRole('Admin', 'Admin').ok).toBe(true);
    });

    test('HR can assign non-Admin roles', () => {
        for (const role of ALLOWED_ROLES.filter((r) => r !== 'Admin')) {
            expect(assertCanAssignRole('HR', role).ok).toBe(true);
        }
    });
});
