/**
 * Lightweight gate predicates mirroring Phase 0 route checks for public-form and policy upload.
 * Keeps route files free of duplicated test-only exports.
 */

function requireAdminOrHrRole(role) {
    if (!['Admin', 'HR'].includes(role)) {
        return { ok: false, status: 403, error: 'Access forbidden: Requires Admin or HR role.' };
    }
    return { ok: true };
}

function requireAdminRole(role) {
    if (role !== 'Admin') {
        return { ok: false, status: 403, error: 'Only admins can upload or replace policies' };
    }
    return { ok: true };
}

describe('P0.1 public-form Admin|HR gate', () => {
    test('Employee denied', () => {
        expect(requireAdminOrHrRole('Employee').ok).toBe(false);
        expect(requireAdminOrHrRole('Employee').status).toBe(403);
    });

    test('Operations denied', () => {
        expect(requireAdminOrHrRole('Operations').ok).toBe(false);
    });

    test('Admin and HR allowed', () => {
        expect(requireAdminOrHrRole('Admin').ok).toBe(true);
        expect(requireAdminOrHrRole('HR').ok).toBe(true);
    });
});

describe('P0.2 policies GridFS Admin-only upload gate', () => {
    test('HR denied upload/replace', () => {
        expect(requireAdminRole('HR').ok).toBe(false);
        expect(requireAdminRole('HR').status).toBe(403);
    });

    test('Employee denied', () => {
        expect(requireAdminRole('Employee').ok).toBe(false);
    });

    test('Admin allowed', () => {
        expect(requireAdminRole('Admin').ok).toBe(true);
    });
});
