/**
 * Mirrors backend/rbac/employeeFieldPermissions.js for FE field gating.
 * Keep in sync when catalogue field map changes.
 */

export const EMPLOYEE_FIELD_PERMISSION_MAP = Object.freeze({
    fullName: 'employee.profile.update',
    email: 'employee.profile.update',
    employeeCode: 'employee.profile.update',
    department: 'employee.profile.update',
    domain: 'employee.profile.update',
    designation: 'employee.profile.update',
    reportingPerson: 'employee.profile.update',
    reportingPersonId: 'employee.profile.update',
    personalDetails: 'employee.personal.update',
    // flattened personal / identity keys used by AdminEmployeeProfileDialog
    dateOfBirth: 'employee.personal.update',
    gender: 'employee.personal.update',
    bloodGroup: 'employee.personal.update',
    maritalStatus: 'employee.personal.update',
    phoneNumber: 'employee.personal.update',
    phoneCountryCode: 'employee.personal.update',
    alternatePhone: 'employee.personal.update',
    personalEmail: 'employee.personal.update',
    addressFlat: 'employee.personal.update',
    addressArea: 'employee.personal.update',
    addressCity: 'employee.personal.update',
    addressState: 'employee.personal.update',
    addressPincode: 'employee.personal.update',
    marriageDate: 'employee.personal.update',
    interests: 'employee.personal.update',
    hobbies: 'employee.personal.update',
    emergencyContactName: 'employee.personal.update',
    emergencyContactNumber: 'employee.personal.update',
    emergencyContactCountryCode: 'employee.personal.update',
    emergencyContactRelationship: 'employee.personal.update',
    emergencyContactEmail: 'employee.personal.update',
    identityDetails: 'employee.identity.update',
    aadhaarNumber: 'employee.identity.update',
    panCardNumber: 'employee.identity.update',
    bankName: 'employee.identity.update',
    accountNumber: 'employee.identity.update',
    ifscCode: 'employee.identity.update',
    bankBranch: 'employee.identity.update',
    uanNumber: 'employee.identity.update',
    pfAccountNumber: 'employee.identity.update',
    joiningDate: 'employee.employment.update',
    employmentStatus: 'employee.employment.update',
    workingDays: 'employee.employment.update',
    internshipDurationMonths: 'employee.employment.update',
    probationDurationMonths: 'employee.employment.update',
    leaveBalances: 'employee.leave_balances.update',
    shiftGroup: 'employee.shift.update',
    alternateSaturdayPolicy: 'employee.shift.update',
    password: 'employee.password.reset',
    role: 'employee.role.assign',
    status: 'employee.activate', // activate/deactivate — refine at save time
    isActive: 'employee.activate',
});

export const EMPLOYEE_EDIT_PERMISSIONS = Object.freeze([
    'employee.profile.update',
    'employee.personal.update',
    'employee.identity.update',
    'employee.employment.update',
    'employee.leave_balances.update',
    'employee.shift.update',
    'employee.role.assign',
    'employee.activate',
    'employee.deactivate',
]);

export function permissionForEmployeeField(fieldName) {
    return EMPLOYEE_FIELD_PERMISSION_MAP[fieldName] || null;
}

/**
 * Strip payload keys the actor cannot update. Mutates a shallow copy.
 */
export function filterEmployeeUpdatePayload(payload, canFn) {
    const next = { ...payload };
    for (const field of Object.keys(EMPLOYEE_FIELD_PERMISSION_MAP)) {
        if (next[field] === undefined) continue;
        if (field === 'role') {
            const needed = next.role === 'Admin' ? 'employee.role.assign.admin' : 'employee.role.assign';
            if (!canFn(needed) && !canFn('employee.role.assign.admin')) {
                delete next.role;
            }
            continue;
        }
        if (field === 'isActive' || field === 'status') {
            const activating = next.isActive === true || next.status === 'Active';
            const needed = activating ? 'employee.activate' : 'employee.deactivate';
            if (!canFn(needed)) {
                delete next.isActive;
                delete next.status;
            }
            continue;
        }
        const perm = EMPLOYEE_FIELD_PERMISSION_MAP[field];
        if (perm && !canFn(perm)) {
            delete next[field];
        }
    }
    return next;
}
