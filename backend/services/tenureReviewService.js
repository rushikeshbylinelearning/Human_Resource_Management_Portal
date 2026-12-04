// Tenure review, shared HR decision, and scheduled employee notices.
// Date math and status changes stay in employmentLifecycleService.

const crypto = require('crypto');
const User = require('../models/User');
const LeaveRequest = require('../models/LeaveRequest');
const AttendanceLog = require('../models/AttendanceLog');
const EarlyCheckoutRequest = require('../models/EarlyCheckoutRequest');
const EmployeeDocument = require('../models/EmployeeDocument');
const AttendanceSummaryService = require('./AttendanceSummaryService');
const NewNotificationService = require('./NewNotificationService');
const { getISTDateString, parseISTDate } = require('../utils/istTime');

const lifecycle = require('./employmentLifecycleService');

function httpError(statusCode, message) {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
}

function summarizeAttendance(days) {
    const summary = {
        totalTenureDays: 0,
        presentDays: 0,
        halfDays: 0,
        fullDayLeaves: 0,
        halfDayLeaves: 0,
        absentDays: 0,
        holidays: 0,
        weeklyOffs: 0,
        totalDaysOff: 0,
        adjustments: 0,
        actualWorkingDays: 0,
    };
    const leaveByCategory = {};
    (days || []).forEach((day) => {
        if (!day || !day.date || day.finalStatus === 'N/A') return;
        summary.totalTenureDays += 1;
        if (day.overriddenByAdmin) summary.adjustments += 1;
        if (day.isHoliday) {
            summary.holidays += 1;
            return;
        }
        if (day.isWeeklyOff && !day.isLeave && !day.isAbsent) {
            summary.weeklyOffs += 1;
            return;
        }
        if (day.isLeave && day.isHalfDay) {
            summary.halfDayLeaves += 1;
            const label = day.halfDayReasonText || 'Half-day leave';
            leaveByCategory[label] = (leaveByCategory[label] || 0) + 0.5;
            return;
        }
        if (day.isLeave) {
            summary.fullDayLeaves += 1;
            const label = day.halfDayReasonText || 'Full-day leave';
            leaveByCategory[label] = (leaveByCategory[label] || 0) + 1;
            return;
        }
        if (day.isAbsent) {
            summary.absentDays += 1;
            return;
        }
        if (day.isHalfDay) {
            summary.halfDays += 1;
            summary.actualWorkingDays += 0.5;
            return;
        }
        summary.presentDays += 1;
        summary.actualWorkingDays += 1;
    });
    summary.totalDaysOff = summary.fullDayLeaves + summary.absentDays;
    summary.explanation = 'Each calendar day is counted once. Holidays and weekly offs are not absences. A half day counts as 0.5 of a working day. Leave and attendance on the same day stay on the leave side so the day is not counted twice.';
    return { summary, leaveByCategory };
}

function noticeStillValid(user, notice) {
    if (!user || !notice) return false;
    if (notice.noticeType === 'congrats' && notice.kind === 'internship') {
        return user.internshipDecision === 'Completed';
    }
    if (notice.noticeType === 'congrats' && notice.kind === 'probation') {
        return user.probationDecision === 'Confirmed' || user.employmentStatus === 'Permanent';
    }
    if (notice.noticeType === 'extension') {
        const decision = notice.kind === 'internship' ? user.internshipDecision : user.probationDecision;
        const end = notice.kind === 'internship' ? user.internshipEndDate : user.probationEndDate;
        const endKey = end ? getISTDateString(end) : '';
        return decision === 'Extended' && endKey === notice.endKey;
    }
    return true;
}

function istDateTimeToUtc(dateKey, time) {
    const [year, month, day] = String(dateKey).split('-').map(Number);
    const [hour, minute] = String(time || '09:00').split(':').map(Number);
    return new Date(Date.UTC(year, month - 1, day, hour - 5, minute - 30, 0));
}

function renderNotice(template, vars) {
    return lifecycle.renderTemplate(template, vars);
}

async function reviewRecipients(user, settings) {
    const ids = new Set();
    const query = [];
    if (settings.recipients.notifyAdmin !== false) query.push({ role: 'Admin', isActive: true });
    const people = query.length
        ? await User.find({ $or: query }).select('_id fullName role isActive').lean()
        : [];
    people.forEach((person) => ids.add(String(person._id)));
    const explicit = [];
    if (settings.recipients.notifyResponsibleHr !== false && user.hrResponsiblePerson) {
        explicit.push(user.hrResponsiblePerson._id || user.hrResponsiblePerson);
    }
    if (settings.recipients.includeAssignedHrIntern !== false && user.hrIntern) {
        explicit.push(user.hrIntern._id || user.hrIntern);
    }
    if (settings.recipients.selectedHrInternUserId) explicit.push(settings.recipients.selectedHrInternUserId);
    if (settings.recipients.notifyReportingManager && user.reportingPerson) {
        explicit.push(user.reportingPerson._id || user.reportingPerson);
    }
    const extra = explicit.length
        ? await User.find({ _id: { $in: explicit }, isActive: true }).select('_id fullName role isActive').lean()
        : [];
    extra.forEach((person) => {
        if (!ids.has(String(person._id))) people.push(person);
        ids.add(String(person._id));
    });
    return people.filter((person) => String(person._id) !== String(user._id));
}

async function maybeSendReviewAlert(user, record, settings) {
    if (!record?.ok || record.closed) return;
    if (settings.reviewAlerts?.enabled === false) return;
    const days = (settings.reviewAlerts?.daysBefore || [1]).map(Number);
    if (!days.includes(record.daysLeft)) return;
    const kindLabel = record.kind === 'internship' ? 'Internship' : 'Probation';
    const start = record.kind === 'internship' ? record.startKey : record.startKey;
    const message = [
        `${kindLabel} completion`,
        'HR action required',
        '',
        `Employee: ${user.fullName}`,
        `${kindLabel} start: ${start}`,
        `Expected completion: ${record.finalEndKey}`,
        `HR notification: ${getISTDateString(new Date())}`,
        '',
        'Open the tenure review for the full history, attendance, and leave summary before you approve, extend, or record a pending decision.',
    ].join('\n');
    const recipients = await reviewRecipients(user, settings);
    for (const recipient of recipients) {
        await NewNotificationService.createAndEmitNotification({
            message,
            type: 'tenure_review_due',
            userId: recipient._id,
            userName: user.fullName,
            recipientType: 'user',
            category: 'admin',
            priority: 'high',
            navigationData: {
                page: 'probation',
                params: {
                    tab: record.kind === 'internship' ? 'internship' : 'probation',
                    focus: String(user._id),
                    review: String(user._id),
                },
            },
            metadata: {
                lifecycle: record.kind,
                employeeId: String(user._id),
                endDate: record.finalEndKey,
                review: true,
            },
            actionData: { actionType: 'navigate', requiresAction: true },
            dedupeKey: `review:${user._id}:${record.kind}:${record.finalEndKey}:${record.daysLeft}:${recipient._id}`,
        });
    }
    await User.updateOne(
        {
            _id: user._id,
            $or: [
                { 'lifecycleReview.status': { $in: [null, 'open'] } },
                { 'lifecycleReview.endKey': { $ne: record.finalEndKey } },
                { lifecycleReview: null },
            ],
        },
        { $set: { lifecycleReview: { kind: record.kind, endKey: record.finalEndKey, status: 'open', remarks: '', at: new Date() } } }
    );
}

async function buildTenureReview(employeeId) {
    const user = await User.findById(employeeId)
        .select('fullName employeeCode email department designation role employmentStatus employeeType profileImageUrl joiningDate internshipStartDate internshipEndDate internshipOriginalEndDate internshipDecision internshipDurationMonths probationStartDate probationEndDate probationOriginalEndDate probationDecision probationDurationMonths confirmationDate hrResponsiblePerson hrIntern mentor reportingPerson lifecycleHistory scheduledLifecycleNotices isActive')
        .lean();
    if (!user) throw httpError(404, 'Employee not found.');
    const kind = user.employmentStatus === 'Intern' || user.internshipDecision ? 'internship' : 'probation';
    const activeKind = user.employmentStatus === 'Intern' ? 'internship' : (user.employmentStatus === 'Probation' ? 'probation' : kind);
    const record = activeKind === 'internship'
        ? lifecycle.computeInternship(user, { leaveDays: 0 })
        : lifecycle.computeProbation(user, { extension: { totalExtensionDays: 0 } });
    const startKey = record.ok ? record.startKey : getISTDateString(user.joiningDate);
    const endKey = record.ok ? record.finalEndKey : getISTDateString(new Date());
    const summaryEnd = endKey < getISTDateString(new Date()) ? endKey : getISTDateString(new Date());
    const rangeEnd = startKey && summaryEnd < startKey ? startKey : summaryEnd;
    const days = startKey ? await AttendanceSummaryService.getEmployeeAttendanceSummary(user._id, startKey, rangeEnd) : [];
    const attendance = summarizeAttendance(days);
    const [pendingLeaves, lateArrivals, earlyCheckouts, documents, people] = await Promise.all([
        LeaveRequest.find({ employee: user._id, status: 'Pending' }).select('requestType leaveType leaveDates reason').lean(),
        AttendanceLog.countDocuments({ user: user._id, attendanceDate: { $gte: startKey, $lte: summaryEnd }, isLate: true }),
        EarlyCheckoutRequest.countDocuments({
            employee: user._id,
            status: 'Approved',
            requestedAt: { $gte: parseISTDate(startKey), $lte: parseISTDate(summaryEnd) },
        }),
        EmployeeDocument.find({ employeeId: user._id }).select('documentTypeLabel status assignedAt note').sort({ assignedAt: -1 }).limit(8).lean(),
        User.find({ _id: { $in: [user.reportingPerson, user.hrResponsiblePerson, user.hrIntern, user.mentor].filter(Boolean) } }).select('fullName').lean(),
    ]);
    const names = new Map(people.map((person) => [String(person._id), person.fullName]));
    const history = [
        user.joiningDate ? { at: getISTDateString(user.joiningDate), action: 'Joined organization', note: 'Original company joining date.' } : null,
        ...((user.lifecycleHistory || []).map((item) => ({
            at: item.at ? getISTDateString(item.at) : '',
            action: item.action,
            note: item.note || '',
            previousEndDate: item.previousEndDate || '',
            newEndDate: item.newEndDate || '',
            byName: item.byName || '',
        }))),
    ].filter(Boolean);
    const extensionNotes = (user.lifecycleHistory || []).filter((item) => String(item.action || '').includes('extended'));
    return {
        employee: {
            employeeId: user._id,
            employeeCode: user.employeeCode,
            fullName: user.fullName,
            profileImageUrl: user.profileImageUrl || '',
            department: user.department || '',
            designation: user.designation || '',
            employmentStatus: user.employmentStatus,
            employeeType: user.employeeType || '',
            joiningDate: user.joiningDate ? getISTDateString(user.joiningDate) : '',
            internshipStartDate: user.internshipStartDate ? getISTDateString(user.internshipStartDate) : '',
            probationStartDate: user.probationStartDate ? getISTDateString(user.probationStartDate) : '',
            expectedCompletion: record.ok ? record.finalEndKey : '',
            originalCompletion: activeKind === 'internship'
                ? (user.internshipOriginalEndDate ? getISTDateString(user.internshipOriginalEndDate) : '')
                : (user.probationOriginalEndDate ? getISTDateString(user.probationOriginalEndDate) : ''),
            reportingManager: names.get(String(user.reportingPerson)) || '',
            hrResponsible: names.get(String(user.hrResponsiblePerson)) || '',
            hrIntern: names.get(String(user.hrIntern)) || '',
            mentor: names.get(String(user.mentor)) || '',
            kind: activeKind,
        },
        history,
        attendance: {
            ...attendance.summary,
            lateArrivals,
            earlyCheckouts,
            leaveByCategory: attendance.leaveByCategory,
            pendingLeaves: pendingLeaves.map((leave) => ({
                requestType: leave.requestType,
                leaveType: leave.leaveType,
                dates: leave.leaveDates?.length || 0,
            })),
            unapprovedAbsences: attendance.summary.absentDays,
        },
        performance: {
            managerFeedback: 'Evaluation not recorded',
            hrRemarks: extensionNotes.map((item) => item.note).filter(Boolean),
            extensionReasons: extensionNotes.map((item) => ({ at: item.at, note: item.note, byName: item.byName })),
            documents: documents.map((doc) => ({
                label: doc.documentTypeLabel,
                status: doc.status,
                note: doc.note || '',
            })),
        },
        schedules: user.scheduledLifecycleNotices || [],
        review: user.lifecycleReview || null,
    };
}

async function assertCanReview(actor, employeeId) {
    const role = actor?.role;
    if (role === 'Admin' || role === 'HR') return;
    const employee = await User.findById(employeeId).select('hrIntern hrResponsiblePerson').lean();
    const settings = await lifecycle.getSettings();
    const actorId = String(actor?.id || actor?.userId || actor?._id || '');
    const allowed = [employee?.hrIntern, employee?.hrResponsiblePerson, settings.recipients.selectedHrInternUserId]
        .filter(Boolean)
        .map((value) => String(value._id || value));
    if (!allowed.includes(actorId)) throw httpError(403, 'You can only review people assigned to you.');
}

async function claimDecision(userId, kind, endKey) {
    const cutoff = new Date(Date.now() - 15 * 60 * 1000);
    const claimed = await User.findOneAndUpdate(
        {
            _id: userId,
            $or: [
                { lifecycleReview: null },
                { 'lifecycleReview.status': { $in: [null, 'open', 'pending'] } },
                { 'lifecycleReview.endKey': { $ne: endKey } },
                { 'lifecycleReview.kind': { $ne: kind } },
                { 'lifecycleReview.status': 'processing', 'lifecycleReview.at': { $lte: cutoff } },
            ],
        },
        { $set: { lifecycleReview: { kind, endKey, status: 'processing', at: new Date() } } },
        { new: false }
    );
    if (!claimed) throw httpError(409, 'A decision is already recorded for this completion.');
    return claimed;
}

async function releaseClaim(userId, kind, endKey) {
    await User.updateOne(
        { _id: userId, 'lifecycleReview.status': 'processing', 'lifecycleReview.endKey': endKey },
        { $set: { lifecycleReview: { kind, endKey, status: 'open', at: new Date() } } }
    );
}

async function finishClaim(userId, kind, endKey, status, remarks, actorId) {
    await User.updateOne(
        { _id: userId },
        { $set: { lifecycleReview: { kind, endKey, status, remarks, by: actorId || null, at: new Date() } } }
    );
}

async function cancelCongrats(userId, kind) {
    await User.updateOne(
        { _id: userId },
        {
            $set: {
                'scheduledLifecycleNotices.$[notice].status': 'Cancelled',
                'scheduledLifecycleNotices.$[notice].failureReason': 'Lifecycle changed before delivery.',
            },
        },
        { arrayFilters: [{ 'notice.kind': kind, 'notice.noticeType': 'congrats', 'notice.status': 'Scheduled' }] }
    );
}

async function queueNotice(user, input) {
    const settings = await lifecycle.getSettings();
    const template = input.message
        || (input.noticeType === 'extension'
            ? settings.employeeNotices.extensionMessage
            : (input.kind === 'internship' ? settings.employeeNotices.internshipCongrats : settings.employeeNotices.probationCongrats));
    const message = renderNotice(template, input.vars);
    const unknown = lifecycle.invalidTemplateVariables(template);
    if (unknown.length) throw httpError(400, `Unknown template variable: ${unknown[0]}`);
    let scheduledAt = new Date();
    if (input.scheduleMode === 'later') {
        if (!input.scheduleDate || !input.scheduleTime) throw httpError(400, 'Choose a notification date and time.');
        scheduledAt = istDateTimeToUtc(input.scheduleDate, input.scheduleTime);
        if (Number.isNaN(scheduledAt.getTime())) throw httpError(400, 'The scheduled time is not valid.');
    }
    const notice = {
        id: crypto.randomUUID(),
        kind: input.kind,
        endKey: input.endKey,
        noticeType: input.noticeType,
        message,
        scheduledAt,
        timezone: 'Asia/Kolkata',
        status: 'Scheduled',
        attempts: 0,
        createdBy: input.actorId || null,
        updatedBy: input.actorId || null,
        recipientId: user._id,
        failureReason: '',
    };
    await User.updateOne({ _id: user._id }, { $push: { scheduledLifecycleNotices: notice } });
    if (input.scheduleMode !== 'later') await deliverDueNotices();
    return notice;
}

async function decide(employeeId, input, actor) {
    await assertCanReview(actor, employeeId);
    const remarks = String(input.remarks || input.reason || '').trim();
    if (!remarks) throw httpError(400, 'Remarks are required.');
    const preview = await buildTenureReview(employeeId);
    const kind = input.kind || preview.employee.kind;
    const endKey = preview.employee.expectedCompletion;
    if (!endKey) throw httpError(400, 'This record does not have a completion date.');
    const actorId = actor?.id || actor?.userId || actor?._id;
    let actorName = actor?.fullName || actor?.name;
    if (!actorName && actorId) {
        const person = await User.findById(actorId).select('fullName').lean();
        actorName = person?.fullName || 'HR';
    }
    actorName = actorName || 'HR';
    await claimDecision(employeeId, kind, endKey);
    let committed = false;
    try {
        if (input.action === 'approve') {
            if (kind === 'internship') {
                await lifecycle.completeInternship(employeeId, { completionDate: input.effectiveDate || endKey, note: remarks }, actorId);
            } else {
                await lifecycle.confirmEmployee({
                    userId: employeeId,
                    effectiveDate: input.effectiveDate || endKey,
                    note: remarks,
                    actorId,
                    deferWelcome: true,
                });
            }
            await finishClaim(employeeId, kind, endKey, 'approved', remarks, actorId);
            committed = true;
            const user = await User.findById(employeeId);
            await queueNotice(user, {
                kind,
                endKey,
                noticeType: 'congrats',
                message: input.message,
                scheduleMode: input.scheduleMode,
                scheduleDate: input.scheduleDate,
                scheduleTime: input.scheduleTime,
                actorId,
                vars: {
                    employee_name: user.fullName,
                    employee_id: user.employeeCode,
                    department: user.department || '',
                    designation: user.designation || '',
                    completion_date: input.effectiveDate || endKey,
                    end_date: input.effectiveDate || endKey,
                    new_end_date: '',
                    hr_name: actorName,
                    lifecycle: kind,
                    days_remaining: '0',
                },
            });
            return { status: 'approved' };
        }
        if (input.action === 'extend') {
            let revised = input.revisedEndDate;
            if (!revised && input.additionalMonths) {
                revised = lifecycle.addCalendarMonths(endKey, Number(input.additionalMonths));
            }
            if (!revised) throw httpError(400, 'Provide a new completion date or an additional duration.');
            if (revised <= endKey) throw httpError(400, 'The new completion date must be later than the current completion date.');
            await cancelCongrats(employeeId, kind);
            const result = kind === 'internship'
                ? await lifecycle.extendInternship(employeeId, { revisedEndDate: revised, reason: remarks }, actorId)
                : await lifecycle.extendProbation(employeeId, { revisedEndDate: revised, additionalMonths: input.additionalMonths, reason: remarks }, actorId);
            const newEnd = result.finalEndDate || revised;
            await finishClaim(employeeId, kind, newEnd, 'extended', remarks, actorId);
            committed = true;
            const user = await User.findById(employeeId);
            await queueNotice(user, {
                kind,
                endKey: newEnd,
                noticeType: 'extension',
                message: input.message,
                scheduleMode: input.scheduleMode,
                scheduleDate: input.scheduleDate,
                scheduleTime: input.scheduleTime,
                actorId,
                vars: {
                    employee_name: user.fullName,
                    employee_id: user.employeeCode,
                    department: user.department || '',
                    designation: user.designation || '',
                    completion_date: endKey,
                    end_date: newEnd,
                    new_end_date: newEnd,
                    hr_name: actorName,
                    lifecycle: kind,
                    days_remaining: '',
                },
            });
            return { status: 'extended', finalEndDate: newEnd };
        }
        if (input.action === 'pending') {
            const user = await User.findById(employeeId);
            user.lifecycleHistory = user.lifecycleHistory || [];
            user.lifecycleHistory.push({
                action: kind === 'internship' ? 'internship_pending' : 'probation_pending',
                at: new Date(),
                by: actorId || null,
                byName: actor?.fullName || actor?.name || 'HR',
                note: remarks,
                previousEndDate: endKey,
                newEndDate: endKey,
            });
            if (user.lifecycleHistory.length > 100) user.lifecycleHistory = user.lifecycleHistory.slice(-100);
            await user.save();
            await finishClaim(employeeId, kind, endKey, 'pending', remarks, actorId);
            committed = true;
            const recipients = await reviewRecipients(user, await lifecycle.getSettings());
            for (const recipient of recipients) {
                await NewNotificationService.createAndEmitNotification({
                    message: `Follow-up: ${user.fullName}'s ${kind} review is still open. ${remarks}`,
                    type: 'tenure_review_due',
                    userId: recipient._id,
                    userName: user.fullName,
                    recipientType: 'user',
                    category: 'admin',
                    priority: 'medium',
                    navigationData: { page: 'probation', params: { tab: kind, review: String(user._id), focus: String(user._id) } },
                    metadata: { lifecycle: kind, employeeId: String(user._id), pending: true },
                    dedupeKey: `followup:${user._id}:${kind}:${endKey}:${getISTDateString(new Date())}:${recipient._id}`,
                });
            }
            if (input.notifyEmployee) {
                await queueNotice(user, {
                    kind,
                    endKey,
                    noticeType: 'pending',
                    message: input.message || 'Your completion review is still with HR. You will be updated when a decision is recorded.',
                    scheduleMode: input.scheduleMode || 'now',
                    scheduleDate: input.scheduleDate,
                    scheduleTime: input.scheduleTime,
                    actorId,
                    vars: {
                        employee_name: user.fullName,
                        employee_id: user.employeeCode,
                        department: user.department || '',
                        designation: user.designation || '',
                        completion_date: endKey,
                        end_date: endKey,
                        new_end_date: '',
                        hr_name: 'HR',
                        lifecycle: kind,
                        days_remaining: '',
                    },
                });
            }
            return { status: 'pending' };
        }
        throw httpError(400, 'Choose approve, extend, or pending.');
    } catch (error) {
        if (!committed) await releaseClaim(employeeId, kind, endKey);
        throw error;
    }
}

async function updateSchedule(employeeId, noticeId, input, actor) {
    await assertCanReview(actor, employeeId);
    const user = await User.findById(employeeId);
    if (!user) throw httpError(404, 'Employee not found.');
    const notice = (user.scheduledLifecycleNotices || []).find((item) => item.id === noticeId);
    if (!notice) throw httpError(404, 'Scheduled notification not found.');
    if (notice.status !== 'Scheduled') throw httpError(400, 'Only a scheduled notification can be changed.');
    if (input.cancel) {
        notice.status = 'Cancelled';
        notice.failureReason = 'Cancelled by HR.';
    } else {
        if (input.message) notice.message = input.message;
        if (input.scheduleDate && input.scheduleTime) notice.scheduledAt = istDateTimeToUtc(input.scheduleDate, input.scheduleTime);
        notice.updatedBy = actor?.id || actor?.userId || null;
    }
    await user.save();
    return notice;
}

const TYPE_FOR_NOTICE = {
    congrats: { internship: 'internship_completed_congrats', probation: 'probation_confirmation_welcome' },
    extension: { internship: 'tenure_extended', probation: 'tenure_extended' },
    pending: { internship: 'tenure_pending_employee', probation: 'tenure_pending_employee' },
};

async function deliverDueNotices() {
    const dueUsers = await User.find({
        scheduledLifecycleNotices: { $elemMatch: { status: 'Scheduled', scheduledAt: { $lte: new Date() } } },
    });
    for (const user of dueUsers) {
        for (const notice of user.scheduledLifecycleNotices || []) {
            if (notice.status !== 'Scheduled' || !notice.scheduledAt || notice.scheduledAt > new Date()) continue;
            const claimed = await User.updateOne(
                { _id: user._id, scheduledLifecycleNotices: { $elemMatch: { id: notice.id, status: 'Scheduled' } } },
                { $set: { 'scheduledLifecycleNotices.$.status': 'Processing' } }
            );
            if (!claimed.modifiedCount) continue;
            try {
                const fresh = await User.findById(user._id).select('fullName employmentStatus internshipDecision probationDecision internshipEndDate probationEndDate confirmationWelcomeSentAt').lean();
                if (!noticeStillValid(fresh, notice)) {
                    await User.updateOne(
                        { _id: user._id, 'scheduledLifecycleNotices.id': notice.id },
                        { $set: { 'scheduledLifecycleNotices.$.status': 'Cancelled', 'scheduledLifecycleNotices.$.failureReason': 'Lifecycle was no longer approved at delivery.' } }
                    );
                    continue;
                }
                const type = (TYPE_FOR_NOTICE[notice.noticeType] || TYPE_FOR_NOTICE.pending)[notice.kind] || 'info';
                await NewNotificationService.createAndEmitNotification({
                    message: notice.message,
                    type,
                    userId: notice.recipientId || user._id,
                    userName: fresh.fullName,
                    recipientType: 'user',
                    category: 'system',
                    priority: 'high',
                    navigationData: { page: 'dashboard' },
                    metadata: { lifecycle: notice.kind, noticeType: notice.noticeType, endDate: notice.endKey },
                    dedupeKey: `notice:${notice.id}`,
                });
                if (notice.noticeType === 'congrats' && notice.kind === 'probation') {
                    await User.updateOne({ _id: user._id }, { $set: { confirmationWelcomeSentAt: new Date() } });
                }
                await User.updateOne(
                    { _id: user._id, 'scheduledLifecycleNotices.id': notice.id },
                    { $set: { 'scheduledLifecycleNotices.$.status': 'Delivered', 'scheduledLifecycleNotices.$.deliveredAt': new Date() } }
                );
            } catch (error) {
                const attempts = (notice.attempts || 0) + 1;
                const retry = attempts < 3;
                await User.updateOne(
                    { _id: user._id, 'scheduledLifecycleNotices.id': notice.id },
                    {
                        $set: {
                            'scheduledLifecycleNotices.$.status': retry ? 'Scheduled' : 'Failed',
                            'scheduledLifecycleNotices.$.attempts': attempts,
                            'scheduledLifecycleNotices.$.failureReason': error.message,
                            'scheduledLifecycleNotices.$.scheduledAt': retry ? new Date(Date.now() + 15 * 60 * 1000) : notice.scheduledAt,
                        },
                    }
                );
            }
        }
    }
}

module.exports = {
    summarizeAttendance,
    noticeStillValid,
    istDateTimeToUtc,
    maybeSendReviewAlert,
    buildTenureReview,
    assertCanReview,
    decide,
    updateSchedule,
    deliverDueNotices,
    cancelCongrats,
};
