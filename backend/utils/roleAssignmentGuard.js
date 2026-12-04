/**
 * Phase 0: prevent privilege escalation via employee create/update role field.
 * Only Admin may assign the Admin role. Full RBAC replaces this in later phases.
 */

const { ALLOWED_ROLES } = require('./roleUtils');

/**
 * @param {string} actorRole - role of the authenticated caller
 * @param {string|undefined|null} targetRole - role being assigned
 * @returns {{ ok: true } | { ok: false, status: number, error: string }}
 */
function assertCanAssignRole(actorRole, targetRole) {
    if (targetRole === undefined || targetRole === null || targetRole === '') {
        return { ok: true };
    }

    const normalizedTarget = String(targetRole).trim();
    if (!ALLOWED_ROLES.includes(normalizedTarget)) {
        return {
            ok: false,
            status: 400,
            error: `Invalid role. Allowed: ${ALLOWED_ROLES.join(', ')}.`,
        };
    }

    if (normalizedTarget === 'Admin' && actorRole !== 'Admin') {
        return {
            ok: false,
            status: 403,
            error: 'Only Admin users can assign the Admin role.',
        };
    }

    return { ok: true };
}

module.exports = {
    ALLOWED_ROLES,
    assertCanAssignRole,
};
