/**
 * Phase 3: smoke that high-risk route modules export routers and that
 * requireFinePermission is referenced in migrated source files.
 */
const fs = require('fs');
const path = require('path');

const ROUTES_ROOT = path.join(__dirname, '..', '..', 'routes');

const EXPECTED = [
    ['settingsRoutes.js', ['settings.notifications.emails', 'settings.security.update', 'settings.teams.configure']],
    ['admin/requests.js', ['attendance.break.extra.decide', 'attendance.early_checkout.decide']],
    ['admin/dashboard.js', ['attendance.admin.dashboard.view']],
    ['admin/publicFormAdmin.js', ['employee.public_form.generate']],
    ['admin/leaves.js', ['leave.org.view', 'leave.create.on_behalf', 'leave.delete', 'leave.allocate', 'leave.year_end.manage']],
    ['admin/attendance.js', ['attendance.summary.others.view', 'attendance.summary.others.edit']],
    ['employees.js', ['employee.view', 'employee.shift.update', 'employee.probation.configure']],
    ['reports.js', ['reports.view']],
    ['onboarding.js', ['onboarding.admin.manage']],
    ['kyc.js', ['kyc.admin.manage']],
    ['employeeDocuments.js', ['employee_docs.admin.manage']],
    ['policyTemplates.js', ['policy_templates.view', 'policy_templates.manage']],
    ['leaveAccrual.js', ['leave.accrual.manage']],
    ['leaveYearRoutes.js', ['leave.years.manage']],
    ['datasetRoutes.js', ['holidays.dataset.manage']],
    ['teaBreakRoutes.js', ['attendance.tea_break.admin.stop']],
    ['newNotifications.js', ['notifications.activity.view', 'notifications.admin.clear']],
    ['analytics.js', ['analytics.view', 'analytics.export']],
    ['payrollRoutes.js', ['payroll.placeholder.access']],
    ['officeLocations.js', ['locations.view', 'locations.manage']],
    ['shifts.js', ['shifts.view', 'shifts.manage']],
    ['manage.js', ['users.permissions.override']],
];

describe('Phase 3 route fine-permission wiring', () => {
    test.each(EXPECTED)('%s includes required permission keys', (relPath, keys) => {
        const full = path.join(ROUTES_ROOT, relPath);
        expect(fs.existsSync(full)).toBe(true);
        const src = fs.readFileSync(full, 'utf8');
        expect(src).toMatch(/requireFinePermission/);
        for (const key of keys) {
            expect(src).toContain(key);
        }
    });

    test('CIF routes include cif.export / cif.archive', () => {
        const cifPath = path.join(__dirname, '..', '..', 'modules', 'cif', 'cif.routes.js');
        expect(fs.existsSync(cifPath)).toBe(true);
        const src = fs.readFileSync(cifPath, 'utf8');
        expect(src).toContain('cif.view');
        expect(src).toContain('cif.manage');
        expect(src).toContain('cif.export');
        expect(src).toContain('cif.archive');
    });

    test('announcementRoutes uses AuthorizationService for manage gates', () => {
        const src = fs.readFileSync(path.join(ROUTES_ROOT, 'announcementRoutes.js'), 'utf8');
        expect(src).toContain('AuthorizationService');
        expect(src).toContain('announcements.manage');
    });

    test('Phase 4 roles API mounts catalogue + permission update', () => {
        const src = fs.readFileSync(path.join(ROUTES_ROOT, 'roles.js'), 'utf8');
        expect(src).toContain("requireFinePermission('roles.view')");
        expect(src).toContain("requireFinePermission('roles.permissions.manage')");
        expect(src).toContain('assertRolePayloadDelegatable');
        const serverSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8');
        expect(serverSrc).toContain("/api/roles");
    });

    test('Phase 5 CIF export/archive no longer require phantom super_admin', () => {
        const cifPath = path.join(__dirname, '..', '..', 'modules', 'cif', 'cif.routes.js');
        const src = fs.readFileSync(cifPath, 'utf8');
        expect(src).not.toMatch(/role !== 'super_admin'/);
        expect(src).toContain('requireCifExport');
        expect(src).toContain('requireCifArchive');
        expect(src).not.toContain('checkSuperAdminAccess');
    });
});
