/**
 * System role permission templates (Phase 1).
 * HR mandatory set matches design Appendix B — optional capabilities excluded.
 */

const {
    CATALOGUE_VERSION,
    ADMIN_PERMISSION_SET_VERSION,
    getAdminBasePermissions,
    validateKeys,
} = require('./permissionCatalogue');

const LEGACY_ROLE_TO_SLUG = Object.freeze({
    Admin: 'admin',
    HR: 'hr',
    Employee: 'employee',
    Intern: 'intern',
    'Operations Intern': 'intern_operations',
    'Management Intern': 'intern_management',
    'HR Intern': 'intern_hr',
    Operations: 'operations',
});

const SLUG_TO_LEGACY_ROLE = Object.freeze({
    admin: 'Admin',
    hr: 'HR',
    employee: 'Employee',
    intern: 'Intern',
    intern_operations: 'Operations Intern',
    intern_management: 'Management Intern',
    intern_hr: 'HR Intern',
    operations: 'Operations',
});

/** Self-service baseline shared by Employee and Intern. */
const SELF_SERVICE_PERMISSIONS = Object.freeze([
    'attendance.clock.in',
    'attendance.clock.out',
    'attendance.break.start',
    'attendance.break.end',
    'attendance.break.extra.request',
    'attendance.early_checkout.request',
    'attendance.summary.own.view',
    'attendance.dashboard.self.view',
    'leave.section.access',
    'leave.own.view',
    'leave.own.apply',
    'leave.own.correct',
    'leave.holidays.view',
    'leave.medical_cert.own.upload',
    'leave.medical_cert.own.view',
    'profile.view',
    'profile.update',
    'profile.avatar.manage',
    'notifications.own.manage',
    'announcements.view',
    'announcements.create',
    'onboarding.self',
    'consent.self',
    'kyc.own',
    'employee_docs.own',
    'resource_request.own.create',
    'resource_request.own.view',
    'resource_request.own.cancel',
    'hr_query.own.create',
    'hr_query.own.view',
    'it_support.own.create',
    'it_support.own.view',
    'policies.view',
]);

/** HR mandatory permissions (design §6.1 / Appendix B). */
const HR_MANDATORY_PERMISSIONS = Object.freeze([
    ...SELF_SERVICE_PERMISSIONS,
    'attendance.summary.others.view',
    'attendance.live.view',
    'leave.org.view',
    'leave.approve',
    'leave.reject',
    'leave.return',
    'probation.view',
    'probation.manage',
    'probation.extend',
    'probation.approve',
    'probation.internship.manage',
    'employee.view',
    'employee.create',
    'employee.profile.update',
    'employee.personal.update',
    'employee.employment.update',
    'employee.activate',
    'employee.deactivate',
    'employee.shift.update',
    'employee.role.assign',
    'employee.org_options.view',
    'employee.public_form.generate',
]);

/** Operations: attendance self-service only (no leaves). */
const OPERATIONS_PERMISSIONS = Object.freeze([
    'attendance.clock.in',
    'attendance.clock.out',
    'attendance.break.start',
    'attendance.break.end',
    'attendance.break.extra.request',
    'attendance.early_checkout.request',
    'attendance.summary.own.view',
    'attendance.dashboard.self.view',
    'profile.view',
    'profile.update',
    'profile.avatar.manage',
    'notifications.own.manage',
    'announcements.view',
    'onboarding.self',
    'consent.self',
    'policies.view',
]);

/** HR Intern: self-service + read-only HR windows (no approve/edit by default). */
const HR_INTERN_PERMISSIONS = Object.freeze([
    ...SELF_SERVICE_PERMISSIONS,
    'attendance.summary.others.view',
    'attendance.live.view',
    'leave.org.view',
    'employee.view',
    'employee.org_options.view',
    'probation.view',
]);

/** Management Intern: self-service baseline (customize further in Roles modal). */
const MANAGEMENT_INTERN_PERMISSIONS = Object.freeze([
    ...SELF_SERVICE_PERMISSIONS,
]);

function assertValidTemplate(name, keys) {
    const { ok, invalid } = validateKeys(keys);
    if (!ok) {
        throw new Error(`Invalid keys in ${name} template: ${invalid.join(', ')}`);
    }
    return keys;
}

const SYSTEM_ROLE_TEMPLATES = Object.freeze({
    admin: Object.freeze({
        slug: 'admin',
        name: 'Admin',
        description: 'System administrator with versioned base permissions',
        isSystem: true,
        protectFromLockout: true,
        legacyRole: 'Admin',
        permissions: assertValidTemplate('admin', getAdminBasePermissions()),
        adminPermissionSetVersion: ADMIN_PERMISSION_SET_VERSION,
    }),
    hr: Object.freeze({
        slug: 'hr',
        name: 'HR',
        description: 'HR least-privilege template (mandatory grants only)',
        isSystem: true,
        protectFromLockout: false,
        legacyRole: 'HR',
        permissions: assertValidTemplate('hr', HR_MANDATORY_PERMISSIONS),
    }),
    employee: Object.freeze({
        slug: 'employee',
        name: 'Employee',
        description: 'Standard employee self-service',
        isSystem: true,
        protectFromLockout: false,
        legacyRole: 'Employee',
        permissions: assertValidTemplate('employee', SELF_SERVICE_PERMISSIONS),
    }),
    intern: Object.freeze({
        slug: 'intern',
        name: 'Intern',
        description: 'Generic intern self-service (legacy)',
        isSystem: true,
        protectFromLockout: false,
        legacyRole: 'Intern',
        permissions: assertValidTemplate('intern', SELF_SERVICE_PERMISSIONS),
    }),
    intern_operations: Object.freeze({
        slug: 'intern_operations',
        name: 'Operations Intern',
        description: 'Operations intern — attendance-focused (no leaves by default)',
        isSystem: true,
        protectFromLockout: false,
        legacyRole: 'Operations Intern',
        family: 'intern',
        permissions: assertValidTemplate('intern_operations', OPERATIONS_PERMISSIONS),
    }),
    intern_management: Object.freeze({
        slug: 'intern_management',
        name: 'Management Intern',
        description: 'Management intern — employee self-service baseline',
        isSystem: true,
        protectFromLockout: false,
        legacyRole: 'Management Intern',
        family: 'intern',
        permissions: assertValidTemplate('intern_management', MANAGEMENT_INTERN_PERMISSIONS),
    }),
    intern_hr: Object.freeze({
        slug: 'intern_hr',
        name: 'HR Intern',
        description: 'HR intern — self-service plus read-only HR views',
        isSystem: true,
        protectFromLockout: false,
        legacyRole: 'HR Intern',
        family: 'intern',
        permissions: assertValidTemplate('intern_hr', HR_INTERN_PERMISSIONS),
    }),
    operations: Object.freeze({
        slug: 'operations',
        name: 'Operations',
        description: 'Restricted attendance-only operations role',
        isSystem: true,
        protectFromLockout: false,
        legacyRole: 'Operations',
        permissions: assertValidTemplate('operations', OPERATIONS_PERMISSIONS),
    }),
});

function getTemplateByLegacyRole(legacyRole) {
    const slug = LEGACY_ROLE_TO_SLUG[legacyRole] || 'employee';
    return SYSTEM_ROLE_TEMPLATES[slug];
}

function permissionsFromLegacyRole(legacyRole) {
    const template = getTemplateByLegacyRole(legacyRole);
    return new Set(template.permissions);
}

module.exports = {
    CATALOGUE_VERSION,
    ADMIN_PERMISSION_SET_VERSION,
    LEGACY_ROLE_TO_SLUG,
    SLUG_TO_LEGACY_ROLE,
    SELF_SERVICE_PERMISSIONS,
    HR_MANDATORY_PERMISSIONS,
    OPERATIONS_PERMISSIONS,
    HR_INTERN_PERMISSIONS,
    MANAGEMENT_INTERN_PERMISSIONS,
    SYSTEM_ROLE_TEMPLATES,
    getTemplateByLegacyRole,
    permissionsFromLegacyRole,
};
