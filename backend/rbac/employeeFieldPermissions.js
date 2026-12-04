/**
 * Phase 2: map employee PUT body fields → permission keys.
 */

const FIELD_PERMISSION_MAP = Object.freeze({
    fullName: 'employee.profile.update',
    email: 'employee.profile.update',
    employeeCode: 'employee.profile.update',
    department: 'employee.profile.update',
    domain: 'employee.profile.update',
    designation: 'employee.profile.update',
    reportingPerson: 'employee.profile.update',
    personalDetails: 'employee.personal.update',
    identityDetails: 'employee.identity.update',
    joiningDate: 'employee.employment.update',
    employmentStatus: 'employee.employment.update',
    workingDays: 'employee.employment.update',
    internshipDurationMonths: 'employee.employment.update',
    probationDurationMonths: 'employee.employment.update',
    leaveBalances: 'employee.leave_balances.update',
    shiftGroup: 'employee.shift.update',
    alternateSaturdayPolicy: 'employee.shift.update',
    password: 'employee.password.reset',
    role: 'employee.role.assign', // Admin assign checked separately
});

/**
 * @param {object} body
 * @returns {string[]} unique permission keys required for the fields present
 */
function requiredPermissionsForEmployeeUpdate(body = {}) {
    const required = new Set();
    for (const [field, permission] of Object.entries(FIELD_PERMISSION_MAP)) {
        if (body[field] !== undefined) {
            required.add(permission);
        }
    }
    if (body.isActive !== undefined) {
        required.add(body.isActive ? 'employee.activate' : 'employee.deactivate');
    }
    return [...required];
}

/**
 * Given actor effective permissions (Set) and body, return denied fields.
 */
function findDeniedEmployeeFields(effectiveSet, body = {}) {
    const denied = [];
    for (const [field, permission] of Object.entries(FIELD_PERMISSION_MAP)) {
        if (body[field] === undefined) continue;
        if (field === 'role' && body.role === 'Admin') {
            if (!effectiveSet.has('employee.role.assign.admin')) {
                denied.push({ field, permission: 'employee.role.assign.admin' });
            }
            continue;
        }
        if (!effectiveSet.has(permission)) {
            denied.push({ field, permission });
        }
    }
    if (body.isActive !== undefined) {
        const perm = body.isActive ? 'employee.activate' : 'employee.deactivate';
        if (!effectiveSet.has(perm)) {
            denied.push({ field: 'isActive', permission: perm });
        }
    }
    return denied;
}

module.exports = {
    FIELD_PERMISSION_MAP,
    requiredPermissionsForEmployeeUpdate,
    findDeniedEmployeeFields,
};
