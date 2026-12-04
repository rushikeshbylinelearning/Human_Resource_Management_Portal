/**
 * Shared role helpers — includes typed intern roles.
 */

const BASE_ROLES = Object.freeze(['Admin', 'HR', 'Employee', 'Intern', 'Operations']);

const INTERN_TYPE_ROLES = Object.freeze([
    'Operations Intern',
    'Management Intern',
    'HR Intern',
]);

const ALLOWED_ROLES = Object.freeze([...BASE_ROLES, ...INTERN_TYPE_ROLES]);

function isInternLike(role) {
    return role === 'Intern' || INTERN_TYPE_ROLES.includes(role);
}

function isOperationsLike(role) {
    return role === 'Operations' || role === 'Operations Intern';
}

/** For sidebar / menu: treat typed interns as matching a listed "Intern" entry. */
function roleAllowedInList(allowedRoles = [], userRole) {
    if (!userRole) return false;
    if (allowedRoles.includes(userRole)) return true;
    if (allowedRoles.includes('Intern') && isInternLike(userRole)) return true;
    if (allowedRoles.includes('Operations') && userRole === 'Operations Intern') return true;
    return false;
}

module.exports = {
    BASE_ROLES,
    INTERN_TYPE_ROLES,
    ALLOWED_ROLES,
    isInternLike,
    isOperationsLike,
    roleAllowedInList,
};
