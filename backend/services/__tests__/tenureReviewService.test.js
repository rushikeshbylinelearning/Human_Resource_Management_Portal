const { summarizeAttendance, noticeStillValid } = require('../tenureReviewService');

describe('tenure review rules', () => {
    test('a day is counted once and holidays are not absences', () => {
        const { summary } = summarizeAttendance([
            { date: '2026-06-01', finalStatus: 'Present', isHoliday: false, isWeeklyOff: false, isLeave: false, isAbsent: false, isHalfDay: false },
            { date: '2026-06-02', finalStatus: 'Holiday', isHoliday: true, isWeeklyOff: false, isLeave: false, isAbsent: true, isHalfDay: false },
            { date: '2026-06-03', finalStatus: 'Weekly Off', isHoliday: false, isWeeklyOff: true, isLeave: false, isAbsent: false, isHalfDay: false },
            { date: '2026-06-04', finalStatus: 'Leave', isHoliday: false, isWeeklyOff: false, isLeave: true, isAbsent: false, isHalfDay: false },
            { date: '2026-06-05', finalStatus: 'Half Day', isHoliday: false, isWeeklyOff: false, isLeave: false, isAbsent: false, isHalfDay: true },
            { date: '2026-06-06', finalStatus: 'Absent', isHoliday: false, isWeeklyOff: false, isLeave: false, isAbsent: true, isHalfDay: false },
        ]);
        expect(summary.totalTenureDays).toBe(6);
        expect(summary.presentDays).toBe(1);
        expect(summary.holidays).toBe(1);
        expect(summary.weeklyOffs).toBe(1);
        expect(summary.fullDayLeaves).toBe(1);
        expect(summary.halfDays).toBe(1);
        expect(summary.absentDays).toBe(1);
        expect(summary.actualWorkingDays).toBe(1.5);
        expect(summary.totalDaysOff).toBe(2);
    });

    test('a scheduled congratulations is invalid after the tenure is extended', () => {
        const notice = { noticeType: 'congrats', kind: 'probation', endKey: '2026-06-30' };
        expect(noticeStillValid({
            employmentStatus: 'Permanent',
            probationDecision: 'Confirmed',
        }, notice)).toBe(true);
        expect(noticeStillValid({
            employmentStatus: 'Probation',
            probationDecision: 'Extended',
            probationEndDate: new Date('2026-07-31T00:00:00.000Z'),
        }, notice)).toBe(false);
    });

    test('an extension notice is valid only for the revised end date', () => {
        const notice = { noticeType: 'extension', kind: 'internship', endKey: '2026-07-31' };
        expect(noticeStillValid({
            internshipDecision: 'Extended',
            internshipEndDate: new Date('2026-07-31T00:00:00.000Z'),
        }, notice)).toBe(true);
        expect(noticeStillValid({
            internshipDecision: 'Completed',
            internshipEndDate: new Date('2026-06-30T00:00:00.000Z'),
        }, notice)).toBe(false);
    });
});
