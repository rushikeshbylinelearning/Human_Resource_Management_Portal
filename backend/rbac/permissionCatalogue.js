/**
 * Central permission catalogue (Phase 1).
 * Keys are stable AuthZ contracts. Admin does NOT auto-receive future keys —
 * only entries with adminDefault: true are in ADMIN_BASE for this version.
 */

const CATALOGUE_VERSION = 1;
const ADMIN_PERMISSION_SET_VERSION = 1;

/** @typedef {'normal'|'high'|'critical'} Risk */

/**
 * @param {string} key
 * @param {object} meta
 */
function def(key, meta = {}) {
    return {
        key,
        module: key.split('.')[0],
        label: meta.label || key,
        description: meta.description || '',
        risk: meta.risk || 'normal',
        adminDefault: meta.adminDefault !== false, // default true for v1 Admin base; set false to exclude
        reviewRequired: meta.reviewRequired === true || meta.risk === 'critical',
        nonDelegatable: meta.nonDelegatable === true,
        implies: meta.implies || [],
    };
}

/** Explicit exclusions from Admin base (must be deliberately added later). */
const ADMIN_BASE_EXCLUSIONS = new Set([
    // none in v1 — Admin base is broad but versioned; new keys default adminDefault:false going forward
]);

const ENTRIES = [
    // Attendance — self
    def('attendance.clock.in', { label: 'Clock in', adminDefault: true }),
    def('attendance.clock.out', { label: 'Clock out', adminDefault: true }),
    def('attendance.break.start', { label: 'Start break', adminDefault: true }),
    def('attendance.break.end', { label: 'End break', adminDefault: true }),
    def('attendance.break.extra.request', { label: 'Request extra break', adminDefault: true }),
    def('attendance.early_checkout.request', { label: 'Request early checkout', adminDefault: true }),
    def('attendance.summary.own.view', { label: 'View own attendance summary', adminDefault: true }),
    def('attendance.dashboard.self.view', { label: 'View personal attendance home', adminDefault: true }),
    def('attendance.log.note.own.update', { label: 'Update own attendance note', adminDefault: true }),

    // Attendance — others / ops
    def('attendance.summary.others.view', { label: 'View others’ attendance summary', adminDefault: true }),
    def('attendance.summary.others.edit', { label: 'Edit others’ attendance', risk: 'high', reviewRequired: true, adminDefault: true }),
    def('attendance.log.delete', { label: 'Delete attendance log', risk: 'high', reviewRequired: true, adminDefault: true }),
    def('attendance.override', { label: 'Override attendance status', risk: 'high', reviewRequired: true, adminDefault: true }),
    def('attendance.bulk.manage', { label: 'Bulk attendance actions', risk: 'high', adminDefault: true }),
    def('attendance.live.view', { label: 'View live attendance', adminDefault: true }),
    def('attendance.muster.view', { label: 'View muster roll', adminDefault: true }),
    def('attendance.admin.dashboard.view', { label: 'View admin attendance dashboard', adminDefault: true }),
    def('attendance.early_checkout.decide', { label: 'Approve/reject early checkout', adminDefault: true }),
    def('attendance.break.extra.decide', { label: 'Approve/reject extra break', adminDefault: true }),
    def('attendance.tea_break.admin.stop', { label: 'Force-stop tea break', adminDefault: true }),
    def('attendance.recalculate', { label: 'Recalculate attendance', risk: 'high', adminDefault: true }),
    def('attendance.absent_to_leave', { label: 'Convert absent to leave', risk: 'high', adminDefault: true }),

    // Leaves
    def('leave.section.access', { label: 'Access leaves module', adminDefault: true }),
    def('leave.own.view', { label: 'View own leaves', adminDefault: true }),
    def('leave.own.apply', { label: 'Apply for leave', adminDefault: true }),
    def('leave.own.correct', { label: 'Correct returned leave', adminDefault: true }),
    def('leave.org.view', { label: 'View all leave applications', adminDefault: true }),
    def('leave.create.on_behalf', { label: 'Create leave for employee', risk: 'high', adminDefault: true }),
    def('leave.approve', { label: 'Approve leave', adminDefault: true }),
    def('leave.reject', { label: 'Reject leave', adminDefault: true }),
    def('leave.return', { label: 'Return leave for correction', adminDefault: true }),
    def('leave.application.edit', { label: 'Edit employee-submitted leave content', risk: 'high', reviewRequired: true, adminDefault: true }),
    def('leave.delete', { label: 'Delete leave request', risk: 'high', reviewRequired: true, adminDefault: true }),
    def('leave.allocate', { label: 'Allocate leave / LOP days', risk: 'high', adminDefault: true }),
    def('leave.year_end.manage', { label: 'Manage year-end leave', risk: 'high', adminDefault: true }),
    def('leave.medical_cert.own.upload', { label: 'Upload own medical certificate', adminDefault: true }),
    def('leave.medical_cert.own.view', { label: 'View own medical certificate', adminDefault: true }),
    def('leave.medical_cert.others.view', { label: 'View others’ medical certificates', risk: 'critical', reviewRequired: true, adminDefault: true }),
    def('leave.holidays.view', { label: 'View holiday calendar', adminDefault: true }),
    def('leave.accrual.manage', { label: 'Manage leave accrual', risk: 'high', adminDefault: true }),
    def('leave.years.manage', { label: 'Manage leave years', risk: 'high', adminDefault: true }),
    def('leave.autoconvert.manage', { label: 'Run leave auto-conversion jobs', risk: 'high', adminDefault: true }),

    // Probation
    def('probation.view', { label: 'View probation tracker', adminDefault: true }),
    def('probation.manage', { label: 'Manage probation decisions', risk: 'high', adminDefault: true }),
    def('probation.extend', { label: 'Extend probation/internship', risk: 'high', adminDefault: true }),
    def('probation.approve', { label: 'Approve tenure review', risk: 'high', adminDefault: true }),
    def('probation.internship.manage', { label: 'Manage internship lifecycle', risk: 'high', adminDefault: true }),
    def('probation.settings.configure', { label: 'Configure probation settings', risk: 'high', adminDefault: true }),
    def('probation.review.self', { label: 'Act as assigned reviewer', adminDefault: true }),

    // Employees
    def('employee.view', { label: 'View employees', adminDefault: true }),
    def('employee.create', { label: 'Create employee', risk: 'high', adminDefault: true }),
    def('employee.profile.update', { label: 'Edit employee profile', adminDefault: true }),
    def('employee.personal.update', { label: 'Edit personal details', adminDefault: true }),
    def('employee.identity.update', { label: 'Edit identity details', risk: 'critical', reviewRequired: true, adminDefault: true }),
    def('employee.employment.update', { label: 'Edit employment details', risk: 'high', adminDefault: true }),
    def('employee.leave_balances.update', { label: 'Edit leave balances', risk: 'high', reviewRequired: true, adminDefault: true }),
    def('employee.shift.update', { label: 'Edit shift / Saturday policy', adminDefault: true }),
    def('employee.activate', { label: 'Activate employee', risk: 'high', adminDefault: true }),
    def('employee.deactivate', { label: 'Deactivate employee', risk: 'high', adminDefault: true }),
    def('employee.password.reset', { label: 'Reset employee password', risk: 'critical', reviewRequired: true, adminDefault: true }),
    def('employee.role.assign', { label: 'Assign non-Admin roles', risk: 'high', adminDefault: true }),
    def('employee.role.assign.admin', { label: 'Assign Admin role', risk: 'critical', reviewRequired: true, nonDelegatable: true, adminDefault: true }),
    def('employee.delete', { label: 'Delete employee', risk: 'critical', reviewRequired: true, adminDefault: true }),
    def('employee.probation.configure', { label: 'Configure employee probation fields', adminDefault: true }),
    def('employee.public_form.generate', { label: 'Generate public profile form links', risk: 'high', adminDefault: true }),
    def('employee.org_options.view', { label: 'View org field options', adminDefault: true }),

    // Settings / scheduling / policies / CIF
    def('settings.view', { label: 'View settings', adminDefault: true }),
    def('settings.notifications.emails', { label: 'Manage HR/hiring emails', adminDefault: true }),
    def('settings.year_end.manage', { label: 'Manage year-end feature flag', adminDefault: true }),
    def('settings.security.update', { label: 'Update security settings', risk: 'critical', reviewRequired: true, adminDefault: true }),
    def('settings.leaves_section.configure', { label: 'Configure leaves section', risk: 'high', adminDefault: true }),
    def('settings.teams.configure', { label: 'Configure Teams integrations', risk: 'high', adminDefault: true }),
    def('shifts.view', { label: 'View shifts', adminDefault: true }),
    def('shifts.manage', { label: 'Manage shifts', adminDefault: true }),
    def('locations.view', { label: 'View office locations', adminDefault: true }),
    def('locations.manage', { label: 'Manage office locations', adminDefault: true }),
    def('locations.geofence.check', { label: 'Check geofence', adminDefault: true }),
    def('holidays.manage', { label: 'Manage holidays', adminDefault: true }),
    def('holidays.dataset.manage', { label: 'Manage holiday datasets', adminDefault: true }),
    def('policies.view', { label: 'View policies', adminDefault: true }),
    def('policies.manage', { label: 'Manage policies', risk: 'high', adminDefault: true }),
    def('policies.feedback.admin', { label: 'Manage policy feedback', adminDefault: true }),
    def('policy_templates.view', { label: 'View policy templates', adminDefault: true }),
    def('policy_templates.manage', { label: 'Manage policy templates', adminDefault: true }),
    def('cif.view', { label: 'View CIF', adminDefault: true }),
    def('cif.manage', { label: 'Manage CIF', risk: 'high', adminDefault: true }),
    def('cif.export', { label: 'Export CIF', risk: 'critical', reviewRequired: true, adminDefault: true }),
    def('cif.archive', { label: 'Archive CIF', risk: 'critical', reviewRequired: true, adminDefault: true }),

    // Delegated / self-service
    def('reports.view', { label: 'View reports', adminDefault: true }),
    def('analytics.view', { label: 'View analytics', adminDefault: true }),
    def('analytics.export', { label: 'Export analytics', adminDefault: true }),
    def('analytics.cache.manage', { label: 'Manage analytics cache', adminDefault: true }),
    def('resource_request.own.create', { label: 'Create resource request', adminDefault: true }),
    def('resource_request.own.view', { label: 'View own resource requests', adminDefault: true }),
    def('resource_request.own.cancel', { label: 'Cancel own resource request', adminDefault: true }),
    def('resource_request.manage', { label: 'Manage resource requests', adminDefault: true }),
    def('hr_query.own.create', { label: 'Create HR query', adminDefault: true }),
    def('hr_query.own.view', { label: 'View own HR queries', adminDefault: true }),
    def('hr_query.manage', { label: 'Manage HR queries', adminDefault: true }),
    def('it_support.own.create', { label: 'Create IT ticket', adminDefault: true }),
    def('it_support.own.view', { label: 'View own IT tickets', adminDefault: true }),
    def('it_support.view', { label: 'View IT tickets (ops)', adminDefault: true }),
    def('it_support.write', { label: 'Update IT tickets', adminDefault: true }),
    def('it_support.assign', { label: 'Assign IT tickets', adminDefault: true }),
    def('ops_logs.view', { label: 'View operational logs', adminDefault: true }),
    def('announcements.view', { label: 'View announcements', adminDefault: true }),
    def('announcements.create', { label: 'Create announcements', adminDefault: true }),
    def('announcements.manage', { label: 'Manage announcements', adminDefault: true }),
    def('onboarding.self', { label: 'Complete own onboarding', adminDefault: true }),
    def('onboarding.admin.manage', { label: 'Manage onboarding compliance', adminDefault: true }),
    def('employee_docs.own', { label: 'Own employee documents', adminDefault: true }),
    def('employee_docs.admin.manage', { label: 'Manage employee documents', adminDefault: true }),
    def('kyc.own', { label: 'Own KYC documents', adminDefault: true }),
    def('kyc.admin.manage', { label: 'Manage KYC', risk: 'high', adminDefault: true }),
    def('notifications.own.manage', { label: 'Manage own notifications', adminDefault: true }),
    def('notifications.activity.view', { label: 'View activity logs', adminDefault: true }),
    def('notifications.admin.clear', { label: 'Clear all notifications', risk: 'high', adminDefault: true }),
    def('profile.view', { label: 'View own profile', adminDefault: true }),
    def('profile.update', { label: 'Update own profile', adminDefault: true }),
    def('profile.avatar.manage', { label: 'Manage own avatar', adminDefault: true }),
    def('consent.self', { label: 'Consent flow', adminDefault: true }),
    def('metrics.view', { label: 'View system metrics', adminDefault: true }),

    // RBAC meta
    def('roles.view', { label: 'View roles', risk: 'high', adminDefault: true }),
    def('roles.create', { label: 'Create roles', risk: 'critical', reviewRequired: true, nonDelegatable: true, adminDefault: true }),
    def('roles.update', { label: 'Update roles', risk: 'critical', reviewRequired: true, adminDefault: true }),
    def('roles.delete', { label: 'Delete roles', risk: 'critical', reviewRequired: true, nonDelegatable: true, adminDefault: true }),
    def('roles.permissions.manage', { label: 'Manage role permissions', risk: 'critical', reviewRequired: true, nonDelegatable: true, adminDefault: true }),
    def('users.permissions.override', { label: 'Override user permissions', risk: 'critical', reviewRequired: true, nonDelegatable: true, adminDefault: true }),
    def('audit.view', { label: 'View authorization audit log', risk: 'high', reviewRequired: true, adminDefault: true }),
    def('payroll.placeholder.access', { label: 'Access payroll placeholder APIs', risk: 'high', adminDefault: true }),
];

const BY_KEY = Object.freeze(
    ENTRIES.reduce((acc, entry) => {
        acc[entry.key] = Object.freeze(entry);
        return acc;
    }, {})
);

const ALL_KEYS = Object.freeze(ENTRIES.map((e) => e.key));

function getPermission(key) {
    return BY_KEY[key] || null;
}

function isValidPermissionKey(key) {
    return Boolean(BY_KEY[key]);
}

function validateKeys(keys) {
    const invalid = [];
    for (const key of keys || []) {
        if (!isValidPermissionKey(key)) invalid.push(key);
    }
    return { ok: invalid.length === 0, invalid };
}

function listByModule() {
    const grouped = {};
    for (const entry of ENTRIES) {
        if (!grouped[entry.module]) grouped[entry.module] = [];
        grouped[entry.module].push(entry);
    }
    return grouped;
}

/** Versioned Admin base — only adminDefault:true and not in exclusions. */
function getAdminBasePermissions() {
    return ALL_KEYS.filter(
        (key) => BY_KEY[key].adminDefault === true && !ADMIN_BASE_EXCLUSIONS.has(key)
    );
}

function expandImplications(keys) {
    const result = new Set(keys);
    let changed = true;
    while (changed) {
        changed = false;
        for (const key of [...result]) {
            const entry = BY_KEY[key];
            if (!entry?.implies?.length) continue;
            for (const implied of entry.implies) {
                if (!result.has(implied) && BY_KEY[implied]) {
                    result.add(implied);
                    changed = true;
                }
            }
        }
    }
    return result;
}

function getNonDelegatableKeys() {
    return ALL_KEYS.filter((key) => BY_KEY[key].nonDelegatable);
}

module.exports = {
    CATALOGUE_VERSION,
    ADMIN_PERMISSION_SET_VERSION,
    ENTRIES,
    BY_KEY,
    ALL_KEYS,
    getPermission,
    isValidPermissionKey,
    validateKeys,
    listByModule,
    getAdminBasePermissions,
    expandImplications,
    getNonDelegatableKeys,
};
