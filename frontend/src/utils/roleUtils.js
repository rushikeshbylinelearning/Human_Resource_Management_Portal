/** Shared FE role helpers — includes typed intern roles. */

export const BASE_ROLES = Object.freeze(['Admin', 'HR', 'Employee', 'Intern', 'Operations']);

export const INTERN_TYPE_ROLES = Object.freeze([
    'Operations Intern',
    'Management Intern',
    'HR Intern',
]);

export const ALLOWED_ROLES = Object.freeze([...BASE_ROLES, ...INTERN_TYPE_ROLES]);

/** Roles shown in employee create/edit dropdowns (Admin may see Admin). */
export const ASSIGNABLE_ROLE_OPTIONS = Object.freeze([
    'Admin',
    'HR',
    'Employee',
    'Intern',
    'Operations Intern',
    'Management Intern',
    'HR Intern',
    'Operations',
]);

export function isInternLike(role) {
    return role === 'Intern' || INTERN_TYPE_ROLES.includes(role);
}

export function isOperationsLike(role) {
    return role === 'Operations' || role === 'Operations Intern';
}

export function roleAllowedInList(allowedRoles = [], userRole) {
    if (!userRole) return false;
    if (allowedRoles.includes(userRole)) return true;
    if (allowedRoles.includes('Intern') && isInternLike(userRole)) return true;
    if (allowedRoles.includes('Operations') && userRole === 'Operations Intern') return true;
    return false;
}

export function roleDisplayLabel(role) {
    return role || '—';
}
