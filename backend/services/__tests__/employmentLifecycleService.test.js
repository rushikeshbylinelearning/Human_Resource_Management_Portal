const lifecycle = require('../employmentLifecycleService');

describe('employment lifecycle dates', () => {
    test('legacy probation without a start date uses the joining date and 6 months', () => {
        const record = lifecycle.computeProbation({
            joiningDate: '2026-01-01',
            employmentStatus: 'Probation',
        }, {
            todayKey: '2026-01-01',
            extension: { totalExtensionDays: 0 },
        });
        expect(record.startKey).toBe('2026-01-01');
        expect(record.durationMonths).toBe(6);
        expect(record.finalEndKey).toBe('2026-07-01');
        expect(record.daysLeft).toBe(lifecycle.diffCalendarDays('2026-01-01', '2026-07-01'));
    });

    test('saved probation duration replaces the 6 month default', () => {
        const record = lifecycle.computeProbation({
            joiningDate: '2026-01-01',
            probationStartDate: '2026-01-01',
            probationDurationMonths: 3,
            employmentStatus: 'Probation',
        }, { todayKey: '2026-01-01', extension: { totalExtensionDays: 0 } });
        expect(record.durationMonths).toBe(3);
        expect(record.finalEndKey).toBe('2026-04-01');
    });

    test('conversion keeps the original joining date and starts probation on the effective date', () => {
        const joiningDate = '2026-01-01';
        const internship = lifecycle.computeInternship({
            joiningDate,
            employmentStatus: 'Intern',
            internshipDurationMonths: 6,
        }, { todayKey: joiningDate, leaveDays: 0 });
        expect(internship.finalEndKey).toBe('2026-07-01');

        const probation = lifecycle.computeProbation({
            joiningDate,
            employmentStatus: 'Probation',
            probationStartDate: '2026-07-01',
            probationDurationMonths: 6,
        }, { todayKey: '2026-07-01', extension: { totalExtensionDays: 0 } });
        expect(probation.joiningKey).toBe('2026-01-01');
        expect(probation.startKey).toBe('2026-07-01');
        expect(probation.finalEndKey).toBe('2027-01-01');
    });

    test('new intern defaults to 3 months from the joining date', () => {
        const record = lifecycle.computeInternship({
            joiningDate: '2026-03-01',
            employmentStatus: 'Intern',
        }, { todayKey: '2026-03-01', leaveDays: 0 });
        expect(record.durationMonths).toBe(3);
        expect(record.startKey).toBe('2026-03-01');
        expect(record.finalEndKey).toBe('2026-06-01');
    });

    test('fractional attendance extensions move the calendar date by whole days only', () => {
        const record = lifecycle.computeProbation({
            joiningDate: '2026-07-01',
            probationDurationMonths: 6,
            employmentStatus: 'Probation',
        }, {
            todayKey: '2026-07-01',
            extension: { totalExtensionDays: 1.5 },
        });
        expect(lifecycle.floorExtensionDays(1.5)).toBe(1);
        expect(record.baseEndKey).toBe('2027-01-01');
        expect(record.finalEndKey).toBe('2027-01-02');
        expect(lifecycle.floorExtensionDays(0.5)).toBe(0);
    });

    test('attendance categories match the tracker rules', () => {
        const totals = lifecycle.countProbationExtensions([
            { finalStatus: 'Leave', isHalfDay: false },
            { finalStatus: 'Leave', isHalfDay: true },
            { finalStatus: 'Absent', isHalfDay: false },
            { finalStatus: 'Absent', isHalfDay: true },
            { finalStatus: 'Half-day' },
            { finalStatus: 'Absent', isHoliday: true },
            { finalStatus: 'Absent', isWeeklyOff: true },
            { finalStatus: 'Present' },
        ]);
        expect(totals).toMatchObject({
            fullDayLeaves: 1,
            halfDayLeaves: 1,
            fullDayAbsents: 1,
            halfDayAbsents: 2,
            totalExtensionDays: 3.5,
        });
    });

    test('internship extensions count approved planned and sick leave only', () => {
        const days = lifecycle.countInternshipLeaveDays([
            { status: 'Approved', requestType: 'Planned', leaveType: 'Full Day', leaveDates: ['2026-02-01', '2026-02-02'] },
            { status: 'Approved', requestType: 'Sick', leaveType: 'Half Day - First Half', leaveDates: ['2026-02-03'] },
            { status: 'Approved', requestType: 'Casual', leaveType: 'Full Day', leaveDates: ['2026-02-04'] },
            { status: 'Rejected', requestType: 'Planned', leaveType: 'Full Day', leaveDates: ['2026-02-05'] },
        ]);
        expect(days).toBe(2.5);
        const record = lifecycle.computeInternship({
            joiningDate: '2026-01-01',
            internshipDurationMonths: 3,
            employmentStatus: 'Intern',
        }, { todayKey: '2026-01-01', leaveDays: days });
        expect(record.baseEndKey).toBe('2026-04-01');
        expect(record.finalEndKey).toBe('2026-04-03');
    });

    test('leave and absence dates group by month', () => {
        const months = lifecycle.groupExtensionMonths([
            ...lifecycle.extensionEntriesFromAttendance([
                { date: '2026-07-02', finalStatus: 'Leave', isHalfDay: false },
                { date: '2026-07-03', finalStatus: 'Absent', isHalfDay: true },
                { date: '2026-08-04', finalStatus: 'Half-day' },
                { date: '2026-07-05', finalStatus: 'Absent', isHoliday: true },
            ]),
            ...lifecycle.extensionEntriesFromLeaves([
                { status: 'Approved', requestType: 'Sick', leaveType: 'Full Day', leaveDates: ['2026-08-11'] },
                { status: 'Approved', requestType: 'Casual', leaveType: 'Full Day', leaveDates: ['2026-08-12'] },
            ]),
        ]);
        expect(months).toEqual([
            {
                month: '2026-07',
                leaveDays: 1,
                absentDays: 0.5,
                leaves: [{ date: '2026-07-02', days: 1, label: 'Leave' }],
                absences: [{ date: '2026-07-03', days: 0.5, label: 'Half-day absent' }],
            },
            {
                month: '2026-08',
                leaveDays: 1,
                absentDays: 0.5,
                leaves: [{ date: '2026-08-11', days: 1, label: 'Sick leave' }],
                absences: [{ date: '2026-08-04', days: 0.5, label: 'Half-day' }],
            },
        ]);
    });

    test('internship absence days push the actual completion date past the base date', () => {
        const record = lifecycle.computeInternship({
            joiningDate: '2026-01-01',
            internshipDurationMonths: 3,
            employmentStatus: 'Intern',
        }, { todayKey: '2026-01-01', leaveDays: 2, absentExtensionDays: 1.5 });
        expect(record.baseEndKey).toBe('2026-04-01');
        expect(record.absentExtensionDays).toBe(1.5);
        expect(record.totalExtensionDays).toBe(3.5);
        expect(record.finalEndKey).toBe('2026-04-04');
    });

    test('an internship extension lock keeps the revised date and ignores further leave math', () => {
        const record = lifecycle.computeInternship({
            joiningDate: '2026-01-01',
            internshipDurationMonths: 3,
            internshipEndDate: '2026-05-15',
            internshipOriginalEndDate: '2026-04-01',
            internshipEndLocked: true,
            internshipDecision: 'Extended',
            employmentStatus: 'Intern',
        }, { todayKey: '2026-04-01', leaveDays: 10 });
        expect(record.originalEndKey).toBe('2026-04-01');
        expect(record.finalEndKey).toBe('2026-05-15');
        expect(record.daysLeft).toBe(lifecycle.diffCalendarDays('2026-04-01', '2026-05-15'));
    });

    test('a probation extension lock uses the revised end date', () => {
        const record = lifecycle.computeProbation({
            joiningDate: '2026-01-01',
            probationStartDate: '2026-01-01',
            probationEndDate: '2026-09-01',
            probationOriginalEndDate: '2026-07-01',
            probationEndLocked: true,
            probationDecision: 'Extended',
            employmentStatus: 'Probation',
        }, { todayKey: '2026-07-01', extension: { totalExtensionDays: 5 } });
        expect(record.finalEndKey).toBe('2026-09-01');
    });

    test('confirmed probation is closed and does not keep extending', () => {
        const record = lifecycle.computeProbation({
            joiningDate: '2026-01-01',
            probationEndDate: '2026-07-01',
            employmentStatus: 'Permanent',
            probationDecision: 'Confirmed',
        }, { todayKey: '2026-08-01', extension: { totalExtensionDays: 4 } });
        expect(record.closed).toBe(true);
        expect(record.finalEndKey).toBe('2026-07-01');
        expect(lifecycle.lifecycleStatus(record, { employmentStatus: 'Permanent', probationDecision: 'Confirmed' })).toBe('Confirmed');
    });

    test('role Intern does not exclude an on-role probation record', () => {
        expect(lifecycle.isProbationCandidate({
            role: 'Intern',
            employmentStatus: 'Probation',
        })).toBe(true);
        expect(lifecycle.isInternshipCandidate({
            role: 'Employee',
            employmentStatus: 'Intern',
        })).toBe(true);
        expect(lifecycle.isProbationCandidate({
            role: 'Intern',
            employmentStatus: 'Intern',
        })).toBe(false);
    });

    test('milestones, repeat buckets, and template variables', () => {
        const alerts = { daysBefore: [30, 15, 7, 3], onCompletion: true, overdue: true };
        expect(lifecycle.activeMilestone(30, alerts, true).id).toBe('before_30');
        expect(lifecycle.activeMilestone(7, alerts, true).id).toBe('before_7');
        expect(lifecycle.activeMilestone(0, alerts, true).id).toBe('due');
        expect(lifecycle.activeMilestone(-2, alerts, true).id).toBe('overdue');
        expect(lifecycle.activeMilestone(-2, alerts, false)).toBeNull();
        expect(lifecycle.occurrenceBucket('2026-01-01', 'once', 1)).toBe('once');
        expect(lifecycle.occurrenceBucket('2026-01-01', 'daily', 1)).not.toBe(
            lifecycle.occurrenceBucket('2026-01-02', 'daily', 1)
        );
        expect(lifecycle.invalidTemplateVariables('Hello {{employee_name}} {{salary}}')).toEqual(['salary']);
        expect(lifecycle.renderTemplate('Hi {{employee_name}}', { employee_name: 'Asha' })).toBe('Hi Asha');
        expect(() => lifecycle.validateSettings({
            ...lifecycle.DEFAULT_SETTINGS,
            templates: { ...lifecycle.DEFAULT_SETTINGS.templates, internshipDue: 'Pay {{salary}}' },
        })).toThrow(/Unknown template variable/);
    });

    test('duration updates do not clear a saved internship length when status stays probation', () => {
        const update = lifecycle.applyDurationUpdate({
            employmentStatus: 'Probation',
            internshipDurationMonths: 6,
            probationDurationMonths: 6,
        }, {
            employmentStatus: 'Probation',
            probationDurationMonths: 4,
            internshipDurationMonths: 6,
        });
        expect(update.probationDurationMonths).toBe(4);
        expect(update.internshipDurationMonths).toBeUndefined();
        expect(update.probationEndLocked).toBe(false);
    });

    test('the employee form cannot silently convert an intern into probation', () => {
        expect(() => lifecycle.applyDurationUpdate({
            employmentStatus: 'Intern',
            internshipDurationMonths: 3,
        }, { employmentStatus: 'Probation' })).toThrow(/Probation Management/);
    });
});
