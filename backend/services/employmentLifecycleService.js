// Single probation and internship calculator.
// Tracker, cron, documents, and dashboard all call this module.
//
// Calendar rounding policy (HR should confirm if a later day is preferred):
// Extension totals are kept to 0.1 day for display. The completion calendar date
// advances by Math.floor(totalExtensionDays). That matches the tracker, which
// passed fractional days to Date.setDate (JavaScript truncates). The cron used
// to Math.ceil the same total. Both now use floor, so a half day does not move
// the date until the halves add up to a full day.
//
// Month convention: 1 July + 6 calendar months = 1 January, via UTC month math
// on the Asia/Kolkata calendar day. joiningDate is never written here.

const NodeCache = require('node-cache');
const User = require('../models/User');
const LeaveRequest = require('../models/LeaveRequest');
const Setting = require('../models/Setting');
const EmployeeDocument = require('../models/EmployeeDocument');
const AttendanceSummaryService = require('./AttendanceSummaryService');
const NewNotificationService = require('./NewNotificationService');
const { sendEmail } = require('./mailService');
const { syncOrgFields } = require('../utils/syncOrgFields');
const { getISTDateString, parseISTDate } = require('../utils/istTime');

const SETTINGS_KEY = 'employmentLifecycleNotifications';
const EMAIL_DEDUPE_KEY = 'lifecycleEmailDedupe';
const LOCK_KEY = 'lifecycleReminderLock';
const COMPLETING_SOON_DAYS = 15;
const DEFAULT_PROBATION_MONTHS = 6;
const DEFAULT_INTERNSHIP_MONTHS = 3;
const TRACKER_TTL_SECONDS = 60;

const trackerCache = new NodeCache({ stdTTL: TRACKER_TTL_SECONDS, checkperiod: 30 });

const ALLOWED_TEMPLATE_VARS = [
    'employee_name',
    'employee_id',
    'department',
    'designation',
    'end_date',
    'days_remaining',
    'hr_name',
    'completion_date',
    'new_end_date',
    'lifecycle',
];

const DEFAULT_TEMPLATES = {
    internshipApproaching: 'Internship for {{employee_name}} ({{employee_id}}) in {{department}} ends on {{end_date}}. {{days_remaining}} day(s) remaining.',
    internshipDue: 'Internship for {{employee_name}} ({{employee_id}}) reaches its end date on {{end_date}}.',
    internshipOverdue: 'Internship for {{employee_name}} ({{employee_id}}) is overdue. Expected end date was {{end_date}}.',
    probationApproaching: 'Probation for {{employee_name}} ({{employee_id}}) in {{department}} ends on {{end_date}}. {{days_remaining}} day(s) remaining.',
    probationDue: 'Probation for {{employee_name}} ({{employee_id}}) reaches its end date on {{end_date}}.',
    probationOverdue: 'Probation for {{employee_name}} ({{employee_id}}) is overdue. Expected end date was {{end_date}}.',
    confirmationWelcome: 'Congratulations! You have successfully completed your probation period and are now a confirmed employee. Welcome to the next chapter of your journey with us!',
};

const DEFAULT_SETTINGS = {
    internshipAlerts: { daysBefore: [30, 15, 7, 3], onCompletion: true, overdue: true },
    probationAlerts: { daysBefore: [30, 15, 7, 3], onCompletion: true, overdue: true },
    frequency: {
        mode: 'once',
        customIntervalDays: 1,
        maxCount: 3,
        deliveryTime: '09:00',
        dayBasis: 'calendar',
        overdueEnabled: true,
        stopAfterCompletion: true,
        stopAfterConversion: true,
        escalation: false,
    },
    recipients: {
        notifyAdmin: true,
        notifyHr: false,
        notifyResponsibleHr: true,
        notifySelectedHrUser: false,
        selectedHrUserId: null,
        notifyReportingManager: true,
        notifyEmployeeOnConfirmation: true,
        includeAssignedHrIntern: true,
        selectedHrInternUserId: null,
    },
    reviewAlerts: { enabled: true, daysBefore: [1] },
    employeeNotices: {
        allowScheduling: true,
        internshipCongrats: 'Congratulations on completing your internship!\n\nWe are delighted to announce that you have successfully completed your internship with Byline Learning Solutions.\n\nThank you for your dedication, contribution, and efforts throughout your internship.\n\nWe wish you continued success in your professional journey!\n\nByline Learning Solutions · Human Resources',
        probationCongrats: 'Congratulations! You are now a confirmed employee!\n\nCongratulations on successfully completing your probation period.\n\nYour dedication and contribution are appreciated. We are delighted to have you as a confirmed member of the Byline Learning Solutions team.\n\nWelcome to the next chapter of your journey with us!\n\nByline Learning Solutions · Human Resources',
        extensionMessage: 'Your {{lifecycle}} period has been extended until {{new_end_date}}. Please contact HR if you require further clarification.',
    },
    templates: { ...DEFAULT_TEMPLATES },
};

function httpError(statusCode, message) {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
}

function dateKeyFromParts(year, month, day) {
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function partsOf(dateKey) {
    const [year, month, day] = String(dateKey).split('-').map(Number);
    return { year, month, day };
}

function toDateKey(value) {
    if (!value) return null;
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return value.trim();
    const key = getISTDateString(value);
    return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : null;
}

function requireDateKey(value, label) {
    const key = toDateKey(value);
    if (!key) throw httpError(400, `${label} must be a valid date.`);
    return key;
}

function clampDuration(value, fallback) {
    if (value === undefined || value === null || value === '') return fallback;
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 36) {
        throw httpError(400, 'Duration must be a whole number of months from 1 to 36.');
    }
    return parsed;
}

function addCalendarMonths(dateKey, months) {
    const { year, month, day } = partsOf(dateKey);
    const cursor = new Date(Date.UTC(year, month - 1, day));
    cursor.setUTCMonth(cursor.getUTCMonth() + Number(months || 0));
    return dateKeyFromParts(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, cursor.getUTCDate());
}

function addCalendarDays(dateKey, days) {
    const { year, month, day } = partsOf(dateKey);
    const cursor = new Date(Date.UTC(year, month - 1, day));
    cursor.setUTCDate(cursor.getUTCDate() + Number(days || 0));
    return dateKeyFromParts(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, cursor.getUTCDate());
}

function diffCalendarDays(fromKey, toKey) {
    const from = partsOf(fromKey);
    const to = partsOf(toKey);
    const start = Date.UTC(from.year, from.month - 1, from.day);
    const end = Date.UTC(to.year, to.month - 1, to.day);
    return Math.round((end - start) / 86400000);
}

function isWeekday(dateKey) {
    const { year, month, day } = partsOf(dateKey);
    const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    return dow !== 0 && dow !== 6;
}

function workingDaysBetween(fromKey, toKey) {
    const direction = diffCalendarDays(fromKey, toKey);
    if (direction === 0) return 0;
    const step = direction > 0 ? 1 : -1;
    let count = 0;
    let cursor = fromKey;
    let guard = 0;
    while (cursor !== toKey && guard < 800) {
        cursor = addCalendarDays(cursor, step);
        if (isWeekday(cursor)) count += step;
        guard += 1;
    }
    return count;
}

function floorExtensionDays(value) {
    const numeric = Number(value) || 0;
    if (numeric <= 0) return 0;
    return Math.floor(numeric);
}

function roundOneDecimal(value) {
    return Math.round((Number(value) || 0) * 10) / 10;
}

function storedDuration(value, fallback) {
    const parsed = Number(value);
    if (Number.isInteger(parsed) && parsed > 0) return parsed;
    return fallback;
}

function probationIsClosed(user) {
    return user.employmentStatus === 'Permanent'
        || user.probationStatus === 'Permanent'
        || user.probationDecision === 'Confirmed'
        || user.probationDecision === 'Unsuccessful';
}

function internshipIsClosed(user) {
    return ['Completed', 'Discontinued', 'Converted'].includes(user.internshipDecision);
}

function resolveProbationStartKey(user) {
    return toDateKey(user.probationStartDate) || toDateKey(user.joiningDate) || toDateKey(user.createdAt);
}

function resolveInternshipStartKey(user) {
    return toDateKey(user.internshipStartDate) || toDateKey(user.joiningDate) || toDateKey(user.createdAt);
}

function countProbationExtensions(attendanceSummary) {
    let fullDayLeaves = 0;
    let halfDayLeaves = 0;
    let fullDayAbsences = 0;
    let halfDayAbsences = 0;

    (attendanceSummary || []).forEach((day) => {
        if (!day || day.isHoliday || day.isWeeklyOff) return;
        if (day.finalStatus === 'Leave') {
            if (day.isHalfDay) halfDayLeaves += 1;
            else fullDayLeaves += 1;
        }
        if (day.finalStatus === 'Absent') {
            if (day.isHalfDay) halfDayAbsences += 1;
            else fullDayAbsences += 1;
        }
        if (day.finalStatus === 'Half-day') halfDayAbsences += 1;
    });

    const leaveExtensionDays = fullDayLeaves + (halfDayLeaves * 0.5);
    const absentExtensionDays = fullDayAbsences + (halfDayAbsences * 0.5);
    return {
        fullDayLeaves,
        halfDayLeaves,
        fullDayAbsents: fullDayAbsences,
        halfDayAbsents: halfDayAbsences,
        leaveExtensionDays: roundOneDecimal(leaveExtensionDays),
        absentExtensionDays: roundOneDecimal(absentExtensionDays),
        totalExtensionDays: roundOneDecimal(leaveExtensionDays + absentExtensionDays),
    };
}

function countInternshipLeaveDays(leaves) {
    let total = 0;
    (leaves || []).forEach((leave) => {
        if (leave.status && leave.status !== 'Approved') return;
        if (leave.requestType && !['Planned', 'Sick'].includes(leave.requestType)) return;
        const dates = Array.isArray(leave.leaveDates) ? leave.leaveDates.length : 0;
        total += dates * (leave.leaveType === 'Full Day' ? 1 : 0.5);
    });
    return roundOneDecimal(total);
}

function computeProbation(user, options = {}) {
    const todayKey = options.todayKey || getISTDateString(new Date());
    const durationMonths = storedDuration(user.probationDurationMonths, DEFAULT_PROBATION_MONTHS);
    const startKey = resolveProbationStartKey(user);
    if (!startKey) {
        return { ok: false, reason: 'missing-start' };
    }
    const closed = probationIsClosed(user);
    const locked = Boolean(user.probationEndLocked) && toDateKey(user.probationEndDate);
    const extension = options.extension || { totalExtensionDays: 0, leaveExtensionDays: 0, absentExtensionDays: 0, fullDayLeaves: 0, halfDayLeaves: 0, fullDayAbsents: 0, halfDayAbsents: 0 };
    const baseEndKey = addCalendarMonths(startKey, durationMonths);
    const appliedExtension = (closed || locked) ? 0 : floorExtensionDays(extension.totalExtensionDays);
    const finalEndKey = locked || (closed && toDateKey(user.probationEndDate))
        ? (locked || toDateKey(user.probationEndDate))
        : addCalendarDays(baseEndKey, appliedExtension);
    const daysLeft = diffCalendarDays(todayKey, finalEndKey);
    const reminderDaysLeft = options.dayBasis === 'working'
        ? workingDaysBetween(todayKey, finalEndKey)
        : daysLeft;
    return {
        ok: true,
        kind: 'probation',
        closed,
        locked: Boolean(locked),
        startKey,
        joiningKey: toDateKey(user.joiningDate),
        durationMonths,
        baseEndKey,
        finalEndKey,
        daysLeft,
        reminderDaysLeft,
        extension,
        calendarExtensionDays: appliedExtension,
    };
}

function computeInternship(user, options = {}) {
    const todayKey = options.todayKey || getISTDateString(new Date());
    const durationMonths = storedDuration(user.internshipDurationMonths, DEFAULT_INTERNSHIP_MONTHS);
    const startKey = resolveInternshipStartKey(user);
    if (!startKey) return { ok: false, reason: 'missing-start' };
    const closed = internshipIsClosed(user);
    const locked = Boolean(user.internshipEndLocked) && toDateKey(user.internshipEndDate);
    const leaveDays = options.leaveDays != null ? options.leaveDays : countInternshipLeaveDays(options.leaves);
    const absentExtensionDays = options.absentExtensionDays != null ? Number(options.absentExtensionDays) || 0 : 0;
    const totalExtensionDays = roundOneDecimal((Number(leaveDays) || 0) + absentExtensionDays);
    const baseEndKey = addCalendarMonths(startKey, durationMonths);
    const appliedExtension = (closed || locked) ? 0 : floorExtensionDays(totalExtensionDays);
    const finalEndKey = locked || (closed && toDateKey(user.internshipEndDate))
        ? (locked || toDateKey(user.internshipEndDate))
        : addCalendarDays(baseEndKey, appliedExtension);
    const daysLeft = diffCalendarDays(todayKey, finalEndKey);
    const reminderDaysLeft = options.dayBasis === 'working'
        ? workingDaysBetween(todayKey, finalEndKey)
        : daysLeft;
    return {
        ok: true,
        kind: 'internship',
        closed,
        locked: Boolean(locked),
        startKey,
        joiningKey: toDateKey(user.joiningDate),
        durationMonths,
        baseEndKey,
        originalEndKey: toDateKey(user.internshipOriginalEndDate) || baseEndKey,
        finalEndKey,
        daysLeft,
        reminderDaysLeft,
        leaveExtensionDays: roundOneDecimal(leaveDays || 0),
        absentExtensionDays: roundOneDecimal(absentExtensionDays),
        totalExtensionDays,
        calendarExtensionDays: appliedExtension,
    };
}

function lifecycleStatus(record, user) {
    if (!record?.ok) return 'Active';
    if (record.kind === 'internship' && user.internshipDecision === 'Discontinued') return 'Discontinued';
    if (record.kind === 'internship' && user.internshipDecision === 'Converted') return 'Converted to Employee';
    if (record.kind === 'internship' && user.internshipDecision === 'Completed') return 'Completed';
    if (record.kind === 'probation' && (user.probationDecision === 'Confirmed' || user.employmentStatus === 'Permanent')) return 'Confirmed';
    if (record.kind === 'probation' && user.probationDecision === 'Unsuccessful') return 'Discontinued';
    if (record.startKey && record.startKey > (record.todayKey || getISTDateString(new Date()))) return 'Upcoming';
    const extended = (record.extension && record.extension.totalExtensionDays > 0)
        || record.calendarExtensionDays > 0
        || user.probationDecision === 'Extended'
        || user.internshipDecision === 'Extended';
    if (!record.closed && record.daysLeft < 0) return 'Overdue';
    if (!record.closed && record.daysLeft <= COMPLETING_SOON_DAYS) return 'Completing Soon';
    if (extended && !record.closed) return 'Extended';
    if (!record.closed && record.startKey > getISTDateString(new Date())) return 'Upcoming';
    return 'Active';
}

function pendingActionFor(status, kind) {
    if (status === 'Overdue') return kind === 'internship' ? 'Decide internship outcome' : 'Decide probation outcome';
    if (status === 'Completing Soon') return kind === 'internship' ? 'Review internship' : 'Review probation';
    if (status === 'Confirmed' || status === 'Converted to Employee' || status === 'Completed' || status === 'Discontinued') return 'None';
    return 'Monitor';
}

function isProbationCandidate(user) {
    if (!user) return false;
    if (user.probationDecision === 'Unsuccessful') return true;
    if (user.probationDecision === 'Confirmed' || user.employmentStatus === 'Permanent') {
        return Boolean(user.confirmationDate || user.confirmationWelcomeSentAt);
    }
    return user.employmentStatus === 'Probation';
}

function isInternshipCandidate(user) {
    if (!user) return false;
    if (user.internshipDecision) return true;
    return user.employmentStatus === 'Intern';
}

function activeMilestone(daysLeft, alerts, overdueEnabled) {
    if (daysLeft == null || Number.isNaN(daysLeft)) return null;
    const daysBefore = (alerts?.daysBefore || [])
        .map(Number)
        .filter((day) => Number.isInteger(day) && day > 0)
        .sort((a, b) => b - a);
    if (daysLeft < 0) {
        return overdueEnabled && alerts?.overdue !== false
            ? { id: 'overdue', type: 'overdue' }
            : null;
    }
    if (daysLeft === 0) {
        return alerts?.onCompletion ? { id: 'due', type: 'due' } : null;
    }
    if (!daysBefore.length || daysLeft > daysBefore[0]) return null;
    for (let index = 0; index < daysBefore.length; index += 1) {
        const upper = daysBefore[index];
        const lower = daysBefore[index + 1] || 0;
        if (daysLeft <= upper && daysLeft > lower) {
            return { id: `before_${upper}`, type: 'ending_soon' };
        }
    }
    return null;
}

function occurrenceBucket(todayKey, mode, customIntervalDays) {
    if (!mode || mode === 'once') return 'once';
    const interval = mode === 'daily' ? 1
        : mode === 'every_2_days' ? 2
            : mode === 'every_3_days' ? 3
                : mode === 'weekly' ? 7
                    : Math.max(1, Number(customIntervalDays) || 1);
    const epoch = diffCalendarDays('2020-01-01', todayKey);
    return `b${Math.floor(epoch / interval)}`;
}

function notificationTypeFor(kind, milestoneType) {
    if (kind === 'internship') {
        if (milestoneType === 'overdue') return 'internship_overdue';
        if (milestoneType === 'due') return 'internship_completion_due';
        return 'internship_ending_soon';
    }
    if (milestoneType === 'overdue') return 'probation_overdue';
    if (milestoneType === 'due') return 'probation_completion_due';
    return 'probation_ending_soon';
}

function templateFor(kind, milestoneType, settings) {
    const templates = settings.templates || DEFAULT_TEMPLATES;
    if (kind === 'internship' && milestoneType === 'overdue') return templates.internshipOverdue;
    if (kind === 'internship' && milestoneType === 'due') return templates.internshipDue;
    if (kind === 'internship') return templates.internshipApproaching;
    if (milestoneType === 'overdue') return templates.probationOverdue;
    if (milestoneType === 'due') return templates.probationDue;
    return templates.probationApproaching;
}

function invalidTemplateVariables(template) {
    const unknown = [];
    const pattern = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;
    let match = pattern.exec(String(template || ''));
    while (match) {
        if (!ALLOWED_TEMPLATE_VARS.includes(match[1])) unknown.push(match[1]);
        match = pattern.exec(String(template || ''));
    }
    return unknown;
}

function renderTemplate(template, vars) {
    return String(template || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (token, key) => {
        if (!ALLOWED_TEMPLATE_VARS.includes(key)) return token;
        return vars[key] == null ? '' : String(vars[key]);
    });
}

function mergeSettings(raw) {
    const value = raw && typeof raw === 'object' ? raw : {};
    return {
        internshipAlerts: {
            ...DEFAULT_SETTINGS.internshipAlerts,
            ...(value.internshipAlerts || {}),
            daysBefore: Array.isArray(value.internshipAlerts?.daysBefore)
                ? value.internshipAlerts.daysBefore
                : DEFAULT_SETTINGS.internshipAlerts.daysBefore,
        },
        probationAlerts: {
            ...DEFAULT_SETTINGS.probationAlerts,
            ...(value.probationAlerts || {}),
            daysBefore: Array.isArray(value.probationAlerts?.daysBefore)
                ? value.probationAlerts.daysBefore
                : DEFAULT_SETTINGS.probationAlerts.daysBefore,
        },
        frequency: { ...DEFAULT_SETTINGS.frequency, ...(value.frequency || {}) },
        recipients: { ...DEFAULT_SETTINGS.recipients, ...(value.recipients || {}) },
        reviewAlerts: {
            ...DEFAULT_SETTINGS.reviewAlerts,
            ...(value.reviewAlerts || {}),
            daysBefore: Array.isArray(value.reviewAlerts?.daysBefore)
                ? value.reviewAlerts.daysBefore
                : DEFAULT_SETTINGS.reviewAlerts.daysBefore,
        },
        employeeNotices: { ...DEFAULT_SETTINGS.employeeNotices, ...(value.employeeNotices || {}) },
        templates: { ...DEFAULT_TEMPLATES, ...(value.templates || {}) },
    };
}

function validateSettings(input) {
    const settings = mergeSettings(input);
    const checkDays = (days, label) => {
        if (!Array.isArray(days) || days.length > 12) throw httpError(400, `${label} needs a short list of day intervals.`);
        days.forEach((day) => {
            if (!Number.isInteger(Number(day)) || Number(day) < 1 || Number(day) > 365) {
                throw httpError(400, `${label} intervals must be whole days from 1 to 365.`);
            }
        });
    };
    checkDays(settings.internshipAlerts.daysBefore, 'Internship alerts');
    checkDays(settings.probationAlerts.daysBefore, 'Probation alerts');
    checkDays(settings.reviewAlerts.daysBefore, 'HR review alerts');
    const modes = ['once', 'daily', 'every_2_days', 'every_3_days', 'weekly', 'custom'];
    if (!modes.includes(settings.frequency.mode)) throw httpError(400, 'Notification frequency is not recognized.');
    if (!/^\d{2}:\d{2}$/.test(String(settings.frequency.deliveryTime || ''))) {
        throw httpError(400, 'Delivery time must be HH:MM.');
    }
    if (!['calendar', 'working'].includes(settings.frequency.dayBasis)) {
        throw httpError(400, 'Day basis must be calendar or working.');
    }
    const maxCount = Number(settings.frequency.maxCount);
    if (!Number.isInteger(maxCount) || maxCount < 1 || maxCount > 30) {
        throw httpError(400, 'Maximum notification count must be from 1 to 30.');
    }
    settings.frequency.maxCount = maxCount;
    settings.frequency.customIntervalDays = Math.min(90, Math.max(1, Number(settings.frequency.customIntervalDays) || 1));
    Object.values(settings.templates).forEach((template) => {
        const unknown = invalidTemplateVariables(template);
        if (unknown.length) throw httpError(400, `Unknown template variable: ${unknown[0]}`);
    });
    return settings;
}

async function getSettings() {
    const stored = await Setting.findOne({ key: SETTINGS_KEY }).lean();
    return mergeSettings(stored?.value);
}

async function saveSettings(input) {
    const settings = validateSettings(input);
    if (settings.recipients.selectedHrUserId) {
        const selected = await User.findById(settings.recipients.selectedHrUserId).select('_id isActive').lean();
        if (!selected || selected.isActive === false) {
            throw httpError(400, 'The selected HR user must be an active user account.');
        }
    } else {
        settings.recipients.selectedHrUserId = null;
    }
    await Setting.findOneAndUpdate(
        { key: SETTINGS_KEY },
        { $set: { value: settings } },
        { upsert: true, new: true }
    );
    return settings;
}

function invalidateTrackerCache(user) {
    trackerCache.flushAll();
    try {
        const cacheService = require('./cacheService');
        cacheService.invalidateDashboard();
        if (user?._id) cacheService.invalidateUser(String(user._id));
    } catch (error) {
        console.error('[lifecycle] Dashboard cache invalidation failed:', error.message);
    }
}

function getTrackerCache(key) {
    return trackerCache.get(key);
}

function setTrackerCache(key, value) {
    trackerCache.set(key, value);
}

async function loadProbationExtensions(user, sharedData) {
    if (probationIsClosed(user) || (user.probationEndLocked && user.probationEndDate)) {
        return countProbationExtensions([]);
    }
    const startKey = resolveProbationStartKey(user);
    if (!startKey || !user._id) return countProbationExtensions([]);
    const summary = await AttendanceSummaryService.getEmployeeAttendanceSummary(
        user._id,
        startKey,
        new Date(),
        sharedData || null
    );
    return countProbationExtensions(summary);
}

async function loadInternshipLeaves(userId) {
    if (!userId) return [];
    return LeaveRequest.find({
        employee: userId,
        status: 'Approved',
        requestType: { $in: ['Planned', 'Sick'] },
    }).select('status requestType leaveType leaveDates').lean();
}

async function loadInternshipExtensions(user) {
    if (!user || user.internshipEndLocked || internshipIsClosed(user)) {
        return { leaveDays: 0, absentExtensionDays: 0, fullDayAbsents: 0, halfDayAbsents: 0 };
    }
    const leaveDays = countInternshipLeaveDays(await loadInternshipLeaves(user._id));
    const startKey = resolveInternshipStartKey(user);
    if (!startKey || !user._id) {
        return { leaveDays, absentExtensionDays: 0, fullDayAbsents: 0, halfDayAbsents: 0 };
    }
    const summary = await AttendanceSummaryService.getEmployeeAttendanceSummary(
        user._id,
        startKey,
        new Date(),
        null
    );
    const attendance = countProbationExtensions(summary);
    return {
        leaveDays,
        absentExtensionDays: attendance.absentExtensionDays,
        fullDayAbsents: attendance.fullDayAbsents,
        halfDayAbsents: attendance.halfDayAbsents,
    };
}

async function persistProbationSnapshot(user, record) {
    if (!record?.ok || record.closed || record.locked) return;
    if (toDateKey(user.probationEndDate) === record.finalEndKey) return;
    await User.updateOne({ _id: user._id }, { $set: { probationEndDate: parseISTDate(record.finalEndKey) } });
}

async function persistInternshipSnapshot(user, record) {
    if (!record?.ok || record.closed || record.locked) return;
    if (toDateKey(user.internshipEndDate) === record.finalEndKey) return;
    await User.updateOne({ _id: user._id }, { $set: { internshipEndDate: parseISTDate(record.finalEndKey) } });
}

function extensionEntriesFromAttendance(summary, { includeLeave = true } = {}) {
    const entries = [];
    (summary || []).forEach((day) => {
        if (!day || day.isHoliday || day.isWeeklyOff || !day.date) return;
        if (includeLeave && day.finalStatus === 'Leave') {
            const half = Boolean(day.isHalfDay);
            entries.push({
                date: day.date,
                kind: 'leave',
                days: half ? 0.5 : 1,
                label: half ? 'Half-day leave' : 'Leave',
            });
        }
        if (day.finalStatus === 'Absent') {
            const half = Boolean(day.isHalfDay);
            entries.push({
                date: day.date,
                kind: 'absent',
                days: half ? 0.5 : 1,
                label: half ? 'Half-day absent' : 'Absent',
            });
        }
        if (day.finalStatus === 'Half-day') {
            const reason = day.halfDayReasonText ? `Half-day · ${day.halfDayReasonText}` : 'Half-day';
            entries.push({ date: day.date, kind: 'absent', days: 0.5, label: reason });
        }
    });
    return entries;
}

function extensionEntriesFromLeaves(leaves) {
    const entries = [];
    (leaves || []).forEach((leave) => {
        if (leave.status && leave.status !== 'Approved') return;
        if (leave.requestType && !['Planned', 'Sick'].includes(leave.requestType)) return;
        const half = leave.leaveType !== 'Full Day';
        const dates = Array.isArray(leave.leaveDates) ? leave.leaveDates : [];
        dates.forEach((value) => {
            const date = toDateKey(value);
            if (!date) return;
            entries.push({
                date,
                kind: 'leave',
                days: half ? 0.5 : 1,
                label: half ? `Half-day ${leave.requestType || 'leave'}` : `${leave.requestType || 'Leave'} leave`,
            });
        });
    });
    return entries;
}

function groupExtensionMonths(entries) {
    const months = new Map();
    (entries || []).forEach((entry) => {
        const month = String(entry.date || '').slice(0, 7);
        if (!/^\d{4}-\d{2}$/.test(month)) return;
        if (!months.has(month)) {
            months.set(month, { month, leaves: [], absences: [], leaveDays: 0, absentDays: 0 });
        }
        const bucket = months.get(month);
        if (entry.kind === 'leave') {
            bucket.leaves.push({ date: entry.date, days: entry.days, label: entry.label });
            bucket.leaveDays = roundOneDecimal(bucket.leaveDays + entry.days);
        } else {
            bucket.absences.push({ date: entry.date, days: entry.days, label: entry.label });
            bucket.absentDays = roundOneDecimal(bucket.absentDays + entry.days);
        }
    });
    return [...months.values()]
        .sort((a, b) => a.month.localeCompare(b.month))
        .map((bucket) => ({
            ...bucket,
            leaves: bucket.leaves.sort((a, b) => a.date.localeCompare(b.date)),
            absences: bucket.absences.sort((a, b) => a.date.localeCompare(b.date)),
        }));
}

function leaveLabelByDate(leaves) {
    const labels = new Map();
    (leaves || []).forEach((leave) => {
        if (leave.status && leave.status !== 'Approved') return;
        const half = leave.leaveType !== 'Full Day';
        const label = half
            ? `Half-day ${leave.requestType || 'leave'}`
            : `${leave.requestType || 'Leave'} leave`;
        (Array.isArray(leave.leaveDates) ? leave.leaveDates : []).forEach((value) => {
            const date = toDateKey(value);
            if (date) labels.set(date, label);
        });
    });
    return labels;
}

function withLeaveLabels(entries, leaves) {
    const labels = leaveLabelByDate(leaves);
    return entries.map((entry) => (
        entry.kind === 'leave' && labels.get(entry.date)
            ? { ...entry, label: labels.get(entry.date) }
            : entry
    ));
}

async function loadApprovedLeaves(userId) {
    if (!userId) return [];
    return LeaveRequest.find({ employee: userId, status: 'Approved' })
        .select('status requestType leaveType leaveDates')
        .lean();
}

function sumEntryDays(entries, kind) {
    return roundOneDecimal(entries.filter((entry) => entry.kind === kind).reduce((sum, entry) => sum + entry.days, 0));
}

async function getExtensionDetail(userId, kind) {
    const user = await User.findById(userId).select(PEOPLE_SELECT).lean();
    if (!user) throw httpError(404, 'Employee not found.');
    const internship = kind === 'internship';
    let entries = [];
    let record;
    if (internship) {
        const leaves = await loadInternshipLeaves(user._id);
        const startKey = resolveInternshipStartKey(user);
        const summary = startKey
            ? await AttendanceSummaryService.getEmployeeAttendanceSummary(user._id, startKey, new Date(), null)
            : [];
        const attendance = countProbationExtensions(summary);
        entries = extensionEntriesFromLeaves(leaves).concat(extensionEntriesFromAttendance(summary, { includeLeave: false }));
        record = computeInternship(user, {
            leaveDays: countInternshipLeaveDays(leaves),
            absentExtensionDays: attendance.absentExtensionDays,
        });
    } else {
        const startKey = resolveProbationStartKey(user);
        const summary = startKey
            ? await AttendanceSummaryService.getEmployeeAttendanceSummary(user._id, startKey, new Date(), null)
            : [];
        const approvedLeaves = await loadApprovedLeaves(user._id);
        entries = withLeaveLabels(extensionEntriesFromAttendance(summary, { includeLeave: true }), approvedLeaves);
        record = computeProbation(user, { extension: countProbationExtensions(summary) });
    }
    if (!record?.ok) throw httpError(400, 'This record does not have a start date.');
    return {
        employeeId: user._id,
        employeeName: user.fullName,
        employeeCode: user.employeeCode,
        joiningDate: user.joiningDate,
        history: user.lifecycleHistory || [],
        breakdown: {
            locked: Boolean(record.locked),
            closed: Boolean(record.closed),
            baseEndDate: record.baseEndKey,
            actualEndDate: record.finalEndKey,
            extendedByDays: Math.max(0, diffCalendarDays(record.baseEndKey, record.finalEndKey)),
            leaveDays: sumEntryDays(entries, 'leave'),
            absentDays: sumEntryDays(entries, 'absent'),
            appliedDays: record.calendarExtensionDays || 0,
            months: groupExtensionMonths(entries),
        },
    };
}

function personName(value) {
    if (!value) return '';
    if (typeof value === 'string') return '';
    return value.fullName || '';
}

function toProbationRow(user, record) {
    const status = lifecycleStatus(record, user);
    const extension = record.extension || {};
    return {
        employeeId: user._id,
        employeeName: user.fullName,
        employeeCode: user.employeeCode,
        email: user.email,
        department: user.department,
        designation: user.designation,
        role: user.role,
        employmentStatus: user.employmentStatus,
        employeeType: user.employeeType,
        probationStatus: user.probationStatus,
        joiningDate: record.joiningKey || record.startKey,
        originalJoiningDate: record.joiningKey,
        probationStartDate: record.startKey,
        probationDurationMonths: record.durationMonths,
        baseProbationEndDate: record.baseEndKey,
        probationPeriodEnd: record.baseEndKey,
        finalProbationEndDate: record.finalEndKey,
        daysLeft: record.daysLeft,
        fullDayLeaves: extension.fullDayLeaves || 0,
        halfDayLeaves: extension.halfDayLeaves || 0,
        leaveExtensionDays: extension.leaveExtensionDays || 0,
        fullDayAbsents: extension.fullDayAbsents || 0,
        halfDayAbsents: extension.halfDayAbsents || 0,
        absentExtensionDays: extension.absentExtensionDays || 0,
        totalExtensionDays: extension.totalExtensionDays || 0,
        extendedByDays: Math.max(0, diffCalendarDays(record.baseEndKey, record.finalEndKey)),
        reportingManager: personName(user.reportingPerson),
        hrResponsible: personName(user.hrResponsiblePerson),
        reportingPersonId: user.reportingPerson?._id || user.reportingPerson || null,
        hrResponsiblePersonId: user.hrResponsiblePerson?._id || user.hrResponsiblePerson || null,
        isActive: user.isActive !== false,
        status,
        pendingAction: pendingActionFor(status, 'probation'),
        lifecycle: 'probation',
    };
}

function toInternshipRow(user, record) {
    const status = lifecycleStatus(record, user);
    return {
        employeeId: user._id,
        employeeName: user.fullName,
        employeeCode: user.employeeCode,
        email: user.email,
        department: user.department,
        designation: user.designation,
        role: user.role,
        employmentStatus: user.employmentStatus,
        joiningDate: record.joiningKey || record.startKey,
        originalJoiningDate: record.joiningKey,
        internshipStartDate: record.startKey,
        internshipDurationMonths: record.durationMonths,
        internshipOriginalEndDate: record.originalEndKey,
        baseInternshipEndDate: record.baseEndKey,
        finalInternshipEndDate: record.finalEndKey,
        leaveExtensionDays: record.leaveExtensionDays || 0,
        absentExtensionDays: record.absentExtensionDays || 0,
        fullDayAbsents: record.fullDayAbsents || 0,
        halfDayAbsents: record.halfDayAbsents || 0,
        totalExtensionDays: record.totalExtensionDays || 0,
        extendedByDays: Math.max(0, diffCalendarDays(record.baseEndKey, record.finalEndKey)),
        daysLeft: record.daysLeft,
        mentor: personName(user.mentor),
        reportingManager: personName(user.reportingPerson),
        hrResponsible: personName(user.hrResponsiblePerson),
        reportingPersonId: user.reportingPerson?._id || user.reportingPerson || null,
        hrResponsiblePersonId: user.hrResponsiblePerson?._id || user.hrResponsiblePerson || null,
        mentorId: user.mentor?._id || user.mentor || null,
        internshipDecision: user.internshipDecision || 'Active',
        isActive: user.isActive !== false,
        status,
        pendingAction: pendingActionFor(status, 'internship'),
        conversionDecision: user.internshipDecision === 'Converted' ? 'Converted' : 'Pending',
        lifecycle: 'internship',
    };
}

const PEOPLE_SELECT = 'fullName employeeCode email department designation role employmentStatus employeeType probationStatus isActive joiningDate createdAt probationStartDate probationEndDate probationDurationMonths probationEndLocked probationDecision probationOriginalEndDate confirmationDate confirmationWelcomeSentAt internshipStartDate internshipEndDate internshipOriginalEndDate internshipDurationMonths internshipEndLocked internshipDecision internshipCompletedAt internshipDiscontinuedAt reportingPerson hrResponsiblePerson mentor lifecycleHistory';

function validUserId(value) {
    if (!value || value === '') return null;
    const id = value._id || value;
    const text = String(id);
    return /^[a-fA-F0-9]{24}$/.test(text) ? text : null;
}

async function attachPeople(users) {
    const fields = ['reportingPerson', 'hrResponsiblePerson', 'mentor'];
    const ids = [];
    users.forEach((user) => {
        fields.forEach((field) => {
            const id = validUserId(user[field]);
            if (id) ids.push(id);
        });
    });
    const people = ids.length
        ? await User.find({ _id: { $in: ids } }).select('fullName').lean()
        : [];
    const names = new Map(people.map((person) => [String(person._id), person]));
    users.forEach((user) => {
        fields.forEach((field) => {
            const id = validUserId(user[field]);
            user[field] = id ? (names.get(id) || null) : null;
        });
    });
    return users;
}

async function listProbation({ persist = false, sharedData = null } = {}) {
    const users = await attachPeople(await User.find({
        isActive: { $ne: false },
        $or: [
            { employmentStatus: 'Probation' },
            { probationDecision: { $in: ['Unsuccessful', 'Confirmed'] } },
        ],
    }).select(PEOPLE_SELECT).lean());
    const rows = [];
    for (const user of users) {
        if (!isProbationCandidate(user)) continue;
        if (user.employmentStatus === 'Intern') continue;
        if (user.employmentStatus !== 'Probation' && (user.probationDecision === 'Confirmed' || user.employmentStatus === 'Permanent')) {
            const confirmedKey = toDateKey(user.confirmationDate);
            if (!confirmedKey || diffCalendarDays(confirmedKey, getISTDateString(new Date())) > 90) continue;
        }
        try {
            const extension = await loadProbationExtensions(user, sharedData);
            const record = computeProbation(user, { extension });
            if (!record.ok) continue;
            if (persist) await persistProbationSnapshot(user, record);
            rows.push(toProbationRow(user, record));
        } catch (error) {
            console.error(`[lifecycle] Probation row failed for ${user._id}:`, error.message);
        }
    }
    return rows;
}

async function listInternships({ persist = false } = {}) {
    const users = await attachPeople(await User.find({
        isActive: { $ne: false },
        $or: [
            { employmentStatus: 'Intern' },
            { internshipDecision: { $in: ['Active', 'Extended', 'Completed', 'Discontinued', 'Converted'] } },
        ],
    }).select(PEOPLE_SELECT).lean());
    const rows = [];
    for (const user of users) {
        if (!isInternshipCandidate(user)) continue;
        try {
            const extension = await loadInternshipExtensions(user);
            const record = computeInternship(user, {
                leaveDays: extension.leaveDays,
                absentExtensionDays: extension.absentExtensionDays,
            });
            record.fullDayAbsents = extension.fullDayAbsents;
            record.halfDayAbsents = extension.halfDayAbsents;
            if (!record.ok) continue;
            if (persist) await persistInternshipSnapshot(user, record);
            rows.push(toInternshipRow(user, record));
        } catch (error) {
            console.error(`[lifecycle] Internship row failed for ${user._id}:`, error.message);
        }
    }
    return rows;
}

function lightProbation(user) {
    const view = user.probationEndDate ? { ...user, probationEndLocked: true } : user;
    return computeProbation(view, { extension: { totalExtensionDays: 0 } });
}

function lightInternship(user) {
    const view = user.internshipEndDate ? { ...user, internshipEndLocked: true } : user;
    return computeInternship(view, { leaveDays: 0 });
}

async function buildDashboardLifecycle() {
    const users = await User.find({
        isActive: true,
        $or: [
            { employmentStatus: { $in: ['Probation', 'Intern'] } },
            { probationDecision: 'Extended' },
            { internshipDecision: { $in: ['Active', 'Extended'] } },
        ],
    }).select('fullName employeeCode department employmentStatus employeeType probationStatus isActive joiningDate createdAt probationStartDate probationEndDate probationDurationMonths probationEndLocked probationDecision internshipStartDate internshipEndDate internshipDurationMonths internshipEndLocked internshipDecision hrResponsiblePerson reportingPerson mentor').lean();
    await attachPeople(users);
    const probation = [];
    const internships = [];
    users.forEach((user) => {
        if (user.employmentStatus === 'Probation' && user.probationDecision !== 'Unsuccessful' && user.probationDecision !== 'Confirmed') {
            const record = lightProbation(user);
            if (record.ok) probation.push(toProbationRow(user, record));
        }
        if (user.employmentStatus === 'Intern' && !internshipIsClosed(user)) {
            const record = lightInternship(user);
            if (record.ok) internships.push(toInternshipRow(user, record));
        }
    });
    const openProbation = probation.filter((row) => !['Confirmed', 'Discontinued'].includes(row.status));
    const openInternships = internships.filter((row) => !['Completed', 'Discontinued', 'Converted to Employee'].includes(row.status));
    const countStatus = (rows, status) => rows.filter((row) => row.status === status).length;
    const upcoming = [...openInternships, ...openProbation]
        .sort((a, b) => a.daysLeft - b.daysLeft)
        .slice(0, 8)
        .map((row) => ({
            employeeId: row.employeeId,
            name: row.employeeName,
            department: row.department || '',
            endDate: row.finalInternshipEndDate || row.finalProbationEndDate,
            daysLeft: row.daysLeft,
            hrName: row.hrResponsible || 'Unassigned',
            status: row.status,
            action: row.pendingAction,
            tab: row.lifecycle === 'internship' ? 'internship' : 'probation',
        }));
    return {
        activeInternships: openInternships.length,
        internshipsCompletingSoon: countStatus(openInternships, 'Completing Soon'),
        activeProbation: openProbation.length,
        probationsCompletingSoon: countStatus(openProbation, 'Completing Soon'),
        pendingDecisions: countStatus(openInternships, 'Completing Soon')
            + countStatus(openInternships, 'Overdue')
            + countStatus(openProbation, 'Completing Soon')
            + countStatus(openProbation, 'Overdue'),
        overdue: countStatus(openInternships, 'Overdue') + countStatus(openProbation, 'Overdue'),
        upcoming,
    };
}

async function overlayAuthoritativeProbationDates(employee) {
    if (!employee || employee.employmentStatus === 'Intern') return employee;
    const closed = employee.employmentStatus === 'Permanent' || employee.probationDecision === 'Confirmed';
    if (closed && employee.probationEndDate) return employee;
    const involved = employee.employmentStatus === 'Probation'
        || employee.probationStartDate
        || employee.probationDurationMonths
        || employee.probationStatus === 'On Probation';
    if (!involved) return employee;
    const extension = await loadProbationExtensions(employee);
    const record = computeProbation(employee, { extension });
    if (!record.ok) return employee;
    employee.probationStartDate = employee.probationStartDate || parseISTDate(record.startKey);
    employee.probationEndDate = parseISTDate(record.finalEndKey);
    employee.probationDurationMonths = employee.probationDurationMonths || record.durationMonths;
    if (employee._id && !closed) await persistProbationSnapshot(employee, record);
    return employee;
}

function pushHistory(user, entry) {
    if (!Array.isArray(user.lifecycleHistory)) user.lifecycleHistory = [];
    user.lifecycleHistory.push({ at: new Date(), ...entry });
    if (user.lifecycleHistory.length > 100) {
        user.lifecycleHistory = user.lifecycleHistory.slice(-100);
    }
}

async function actorName(actorId) {
    if (!actorId) return 'HR';
    const actor = await User.findById(actorId).select('fullName').lean();
    return actor?.fullName || 'HR';
}

async function assertActiveUser(userId, label) {
    if (!userId) return null;
    if (!require('mongoose').Types.ObjectId.isValid(userId)) {
        throw httpError(400, `${label} is not a valid user.`);
    }
    const person = await User.findById(userId).select('_id isActive fullName').lean();
    if (!person || person.isActive === false) throw httpError(400, `${label} must be an active user.`);
    return person;
}

function applyOrg(user, input) {
    if (input.designation !== undefined && input.designation !== null && input.designation !== '') {
        user.designation = String(input.designation).trim();
    }
    if (input.department !== undefined && input.department !== null && input.department !== '') {
        const org = syncOrgFields({
            department: input.department,
            domain: user.domain,
            designation: user.designation,
        });
        user.department = org.department;
        user.domain = org.domain;
    }
}

async function applyCreateDefaults(payload) {
    const next = { ...payload };
    if (next.employmentStatus === 'Intern') {
        next.employeeType = 'Intern';
        next.probationStatus = 'None';
        next.internshipDurationMonths = clampDuration(next.internshipDurationMonths, DEFAULT_INTERNSHIP_MONTHS);
        next.internshipStartDate = next.internshipStartDate || next.joiningDate;
        next.internshipDecision = 'Active';
        next.internshipEndLocked = false;
        const record = computeInternship(next, { leaveDays: 0 });
        if (record.ok) {
            next.internshipEndDate = parseISTDate(record.finalEndKey);
            next.internshipOriginalEndDate = parseISTDate(record.baseEndKey);
        }
    } else if (next.employmentStatus === 'Probation') {
        next.employeeType = next.employeeType || 'On-Role';
        next.probationStatus = 'On Probation';
        next.probationDecision = 'None';
        next.probationDurationMonths = clampDuration(next.probationDurationMonths, DEFAULT_PROBATION_MONTHS);
        next.probationStartDate = next.probationStartDate || next.joiningDate;
        next.probationEndLocked = false;
        const record = computeProbation(next, { extension: { totalExtensionDays: 0 } });
        if (record.ok) next.probationEndDate = parseISTDate(record.finalEndKey);
    }
    return next;
}

function applyDurationUpdate(current, body) {
    if (body.employmentStatus === 'Probation' && current.employmentStatus === 'Intern' && !current.conversionDate) {
        throw httpError(400, 'Convert this intern from Probation Management so the original joining date stays fixed and probation starts on the conversion date.');
    }
    const update = {};
    if (body.employmentStatus === 'Intern' || (body.employmentStatus === undefined && current.employmentStatus === 'Intern')) {
        if (body.internshipDurationMonths !== undefined || body.employmentStatus === 'Intern') {
            update.internshipDurationMonths = clampDuration(
                body.internshipDurationMonths !== undefined ? body.internshipDurationMonths : current.internshipDurationMonths,
                DEFAULT_INTERNSHIP_MONTHS
            );
            update.internshipEndLocked = false;
        }
        if (body.employmentStatus === 'Intern') {
            update.employeeType = current.conversionDate ? current.employeeType : 'Intern';
            update.probationStatus = current.probationStatus === 'Permanent' ? current.probationStatus : 'None';
            if (!current.internshipDecision) update.internshipDecision = 'Active';
            if (!current.internshipStartDate) update.internshipStartDate = current.joiningDate;
        }
    }
    if (body.employmentStatus === 'Probation' || (body.employmentStatus === undefined && current.employmentStatus === 'Probation')) {
        if (body.probationDurationMonths !== undefined || body.employmentStatus === 'Probation') {
            update.probationDurationMonths = clampDuration(
                body.probationDurationMonths !== undefined ? body.probationDurationMonths : current.probationDurationMonths,
                DEFAULT_PROBATION_MONTHS
            );
            update.probationEndLocked = false;
        }
        if (body.employmentStatus === 'Probation' && current.employmentStatus !== 'Probation' && !current.probationStartDate) {
            update.probationStatus = 'On Probation';
            update.employeeType = 'On-Role';
            update.probationStartDate = current.joiningDate;
            update.probationDecision = 'None';
        }
    }
    return update;
}

async function loadMutable(userId) {
    const user = await User.findById(userId);
    if (!user) throw httpError(404, 'Employee not found.');
    return user;
}

async function convertIntern(userId, input, actorId) {
    const user = await loadMutable(userId);
    if (user.employmentStatus !== 'Intern') throw httpError(400, 'Only an active intern can be converted.');
    if (['Completed', 'Discontinued', 'Converted'].includes(user.internshipDecision)) {
        throw httpError(400, 'This internship is already closed.');
    }
    const joiningBefore = user.joiningDate;
    const effectiveKey = requireDateKey(input.effectiveDate || input.conversionDate, 'Conversion date');
    const startKey = requireDateKey(input.probationStartDate || effectiveKey, 'Probation start date');
    const duration = clampDuration(input.probationDurationMonths, DEFAULT_PROBATION_MONTHS);
    if (input.reportingPerson) await assertActiveUser(input.reportingPerson, 'Reporting manager');
    if (input.hrResponsiblePerson) await assertActiveUser(input.hrResponsiblePerson, 'HR responsible person');
    const name = await actorName(actorId);
    if (!user.internshipStartDate) user.internshipStartDate = user.joiningDate;
    const prior = computeInternship(user, { leaveDays: 0 });
    if (!user.internshipOriginalEndDate && prior.ok) {
        user.internshipOriginalEndDate = parseISTDate(prior.baseEndKey);
    }
    user.internshipDecision = 'Converted';
    user.internshipEndLocked = true;
    user.conversionDate = parseISTDate(effectiveKey);
    user.employeeType = 'On-Role';
    user.employmentStatus = 'Probation';
    user.probationStatus = 'On Probation';
    user.probationDecision = 'None';
    user.probationStartDate = parseISTDate(startKey);
    user.probationDurationMonths = duration;
    user.probationEndLocked = false;
    const probation = computeProbation(user, { extension: { totalExtensionDays: 0 } });
    user.probationEndDate = parseISTDate(probation.finalEndKey);
    user.joiningDate = joiningBefore;
    applyOrg(user, input);
    if (input.reportingPerson !== undefined) user.reportingPerson = input.reportingPerson || null;
    if (input.hrResponsiblePerson !== undefined) user.hrResponsiblePerson = input.hrResponsiblePerson || null;
    pushHistory(user, {
        action: 'internship_converted',
        by: actorId || null,
        byName: name,
        note: input.note || '',
        previousEndDate: prior.ok ? prior.finalEndKey : '',
        newEndDate: probation.finalEndKey,
        metadata: { effectiveDate: effectiveKey, probationStartDate: startKey, durationMonths: duration },
    });
    await user.save();
    invalidateTrackerCache(user);
    await notifyStatusChange(user, 'Intern', 'Probation', actorId);
    return { user, probationEndDate: probation.finalEndKey, joiningDate: toDateKey(user.joiningDate) };
}

async function completeInternship(userId, input, actorId) {
    const user = await loadMutable(userId);
    if (user.employmentStatus !== 'Intern' && user.internshipDecision !== 'Active' && user.internshipDecision !== 'Extended') {
        throw httpError(400, 'Only an open internship can be completed.');
    }
    const completionKey = requireDateKey(input.completionDate || getISTDateString(new Date()), 'Completion date');
    const name = await actorName(actorId);
    user.internshipDecision = 'Completed';
    user.internshipCompletedAt = parseISTDate(completionKey);
    user.internshipEndLocked = true;
    pushHistory(user, {
        action: 'internship_completed',
        by: actorId || null,
        byName: name,
        note: input.note || '',
        newEndDate: completionKey,
    });
    await user.save();
    invalidateTrackerCache(user);
    return { user };
}

async function extendInternship(userId, input, actorId) {
    const user = await loadMutable(userId);
    if (internshipIsClosed(user) && user.internshipDecision !== 'Extended') {
        throw httpError(400, 'A closed internship cannot be extended.');
    }
    if (user.employmentStatus !== 'Intern') throw httpError(400, 'Only an intern can have an internship extended.');
    const revisedKey = requireDateKey(input.revisedEndDate, 'Revised end date');
    if (!input.reason || !String(input.reason).trim()) throw httpError(400, 'An extension reason is required.');
    const name = await actorName(actorId);
    const previous = toDateKey(user.internshipEndDate) || computeInternship(user, { leaveDays: 0 }).finalEndKey;
    if (!user.internshipOriginalEndDate) user.internshipOriginalEndDate = parseISTDate(previous);
    user.internshipEndDate = parseISTDate(revisedKey);
    user.internshipEndLocked = true;
    user.internshipDecision = 'Extended';
    pushHistory(user, {
        action: 'internship_extended',
        by: actorId || null,
        byName: name,
        note: String(input.reason).trim(),
        previousEndDate: previous,
        newEndDate: revisedKey,
    });
    await user.save();
    invalidateTrackerCache(user);
    return { user, finalEndDate: revisedKey };
}

async function discontinueInternship(userId, input, actorId) {
    const user = await loadMutable(userId);
    if (user.employmentStatus !== 'Intern' && !['Active', 'Extended'].includes(user.internshipDecision)) {
        throw httpError(400, 'Only an open internship can be discontinued.');
    }
    if (!input.reason || !String(input.reason).trim()) throw httpError(400, 'A discontinuation reason is required.');
    const when = requireDateKey(input.effectiveDate || getISTDateString(new Date()), 'Discontinuation date');
    const name = await actorName(actorId);
    user.internshipDecision = 'Discontinued';
    user.internshipDiscontinuedAt = parseISTDate(when);
    user.internshipEndLocked = true;
    user.isActive = false;
    pushHistory(user, {
        action: 'internship_discontinued',
        by: actorId || null,
        byName: name,
        note: String(input.reason).trim(),
        newEndDate: when,
    });
    await user.save();
    invalidateTrackerCache(user);
    return { user };
}

async function extendProbation(userId, input, actorId) {
    const user = await loadMutable(userId);
    if (user.employmentStatus !== 'Probation') throw httpError(400, 'Only an employee on probation can be extended.');
    if (probationIsClosed(user)) throw httpError(400, 'This probation is already closed.');
    if (!input.reason || !String(input.reason).trim()) throw httpError(400, 'An extension reason is required.');
    const current = computeProbation(user, { extension: await loadProbationExtensions(user) });
    let revisedKey = input.revisedEndDate ? requireDateKey(input.revisedEndDate, 'Revised end date') : null;
    if (!revisedKey && input.additionalMonths) {
        const extra = clampDuration(input.additionalMonths, 1);
        revisedKey = addCalendarMonths(current.finalEndKey, extra);
    }
    if (!revisedKey) throw httpError(400, 'Provide a revised end date or additional months.');
    const name = await actorName(actorId);
    if (!user.probationOriginalEndDate) user.probationOriginalEndDate = parseISTDate(current.finalEndKey);
    user.probationEndDate = parseISTDate(revisedKey);
    user.probationEndLocked = true;
    user.probationDecision = 'Extended';
    pushHistory(user, {
        action: 'probation_extended',
        by: actorId || null,
        byName: name,
        note: String(input.reason).trim(),
        previousEndDate: current.finalEndKey,
        newEndDate: revisedKey,
    });
    await user.save();
    invalidateTrackerCache(user);
    return { user, finalEndDate: revisedKey };
}

async function markProbationUnsuccessful(userId, input, actorId) {
    const user = await loadMutable(userId);
    if (user.employmentStatus !== 'Probation') throw httpError(400, 'Only an employee on probation can be closed this way.');
    if (!input.reason || !String(input.reason).trim()) throw httpError(400, 'A reason is required.');
    const when = requireDateKey(input.effectiveDate || getISTDateString(new Date()), 'Effective date');
    const name = await actorName(actorId);
    user.probationDecision = 'Unsuccessful';
    user.probationUnsuccessfulAt = parseISTDate(when);
    user.probationEndLocked = true;
    user.isActive = false;
    pushHistory(user, {
        action: 'probation_unsuccessful',
        by: actorId || null,
        byName: name,
        note: String(input.reason).trim(),
        newEndDate: when,
    });
    await user.save();
    invalidateTrackerCache(user);
    return { user };
}

async function confirmEmployee({ userId, effectiveDate, note, documentId, actorId, deferWelcome = false }) {
    if (!effectiveDate) throw httpError(400, 'effectiveDate is required.');
    const effectiveKey = requireDateKey(effectiveDate, 'Confirmation date');
    const user = await loadMutable(userId);
    const previousStatus = user.employmentStatus;
    const alreadyWelcomed = Boolean(user.confirmationWelcomeSentAt);
    const name = await actorName(actorId);
    const joiningBefore = user.joiningDate;
    if (previousStatus !== 'Permanent') {
        user.employmentStatus = 'Permanent';
        user.probationStatus = 'Permanent';
        user.probationDecision = 'Confirmed';
        user.confirmationDate = parseISTDate(effectiveKey);
        user.probationEndLocked = true;
        user.joiningDate = joiningBefore;
        pushHistory(user, {
            action: 'probation_confirmed',
            by: actorId || null,
            byName: name,
            note: note || '',
            newEndDate: effectiveKey,
        });
        await user.save();
    }
    let linkedDoc = null;
    if (documentId) {
        linkedDoc = await EmployeeDocument.findOne({ _id: documentId, employeeId: user._id });
    }
    let auditDoc = null;
    if (previousStatus !== 'Permanent') {
        auditDoc = await EmployeeDocument.create({
            employeeId: user._id,
            employeeName: user.fullName,
            employeeCode: user.employeeCode,
            department: user.department || '',
            employmentStatus: 'Permanent',
            documentType: 'employment_status_change',
            documentTypeLabel: 'Employment Status Change',
            fileRef: linkedDoc?.fileRef || null,
            fileName: linkedDoc?.fileName || '',
            assignedBy: actorId,
            assignedByName: name,
            assignedAt: parseISTDate(effectiveKey),
            method: 'manual',
            requiresAcknowledgment: false,
            note: note || '',
            status: 'acknowledged',
            statusChangeMeta: {
                previousStatus,
                newStatus: 'Permanent',
                effectiveDate: parseISTDate(effectiveKey),
                approverId: actorId || null,
                approverName: name,
            },
            timeline: [{
                event: 'status_changed',
                timestamp: new Date(),
                notes: `Status changed from ${previousStatus} to Permanent by ${name}`,
                performedBy: name,
            }],
        });
        await NewNotificationService.createAndEmitNotification({
            message: 'Your employment status has been updated to Permanent.',
            type: 'employment_status_changed',
            userId: user._id,
            userName: user.fullName,
            recipientType: 'user',
            category: 'system',
            priority: 'high',
            navigationData: { page: 'profile', params: { section: 'documents' } },
            metadata: { previousStatus, newStatus: 'Permanent' },
            dedupeKey: `status:${user._id}:Permanent`,
        });
    }
    const settings = await getSettings();
    if (!deferWelcome && settings.recipients.notifyEmployeeOnConfirmation && !alreadyWelcomed && !user.confirmationWelcomeSentAt) {
        const welcome = renderTemplate(settings.templates.confirmationWelcome, {
            employee_name: user.fullName,
            employee_id: user.employeeCode,
            department: user.department || '',
            designation: user.designation || '',
            end_date: effectiveKey,
            days_remaining: '0',
            hr_name: name,
        });
        const created = await NewNotificationService.createAndEmitNotification({
            message: welcome,
            type: 'probation_confirmation_welcome',
            userId: user._id,
            userName: user.fullName,
            recipientType: 'user',
            category: 'system',
            priority: 'high',
            navigationData: { page: 'dashboard' },
            metadata: { lifecycle: 'probation', milestone: 'welcome' },
            dedupeKey: `welcome:${user._id}`,
        });
        if (created) {
            user.confirmationWelcomeSentAt = new Date();
            await user.save();
        }
    }
    invalidateTrackerCache(user);
    return {
        message: 'Employment status updated.',
        user: {
            _id: user._id,
            employmentStatus: user.employmentStatus,
            confirmationDate: user.confirmationDate,
        },
        auditRecord: auditDoc,
    };
}

async function notifyStatusChange(user, previousStatus, nextStatus, actorId) {
    await NewNotificationService.createAndEmitNotification({
        message: `Your employment status has been updated to ${nextStatus}.`,
        type: 'employment_status_changed',
        userId: user._id,
        userName: user.fullName,
        recipientType: 'user',
        category: 'system',
        priority: 'high',
        navigationData: { page: 'probation', params: { tab: 'probation', focus: String(user._id) } },
        metadata: { previousStatus, newStatus: nextStatus },
        dedupeKey: `status:${user._id}:${nextStatus}`,
    });
    const settings = await getSettings();
    const recipients = await resolveRecipients(user, settings);
    const hrName = await actorName(actorId);
    for (const recipient of recipients) {
        await NewNotificationService.createAndEmitNotification({
            message: `${user.fullName} moved from ${previousStatus} to ${nextStatus}.`,
            type: 'info',
            userId: recipient._id,
            userName: user.fullName,
            recipientType: 'user',
            category: 'admin',
            priority: 'medium',
            navigationData: { page: 'probation', params: { tab: 'probation', focus: String(user._id) } },
            metadata: { lifecycle: 'conversion', employeeId: String(user._id) },
            dedupeKey: `convert:${user._id}:${recipient._id}`,
        });
    }
    await sendLegacyEmail(user, nextStatus, `Status changed from ${previousStatus} to ${nextStatus}. HR owner: ${hrName}.`);
}

async function resolveRecipients(user, settings) {
    const ids = new Set();
    const query = [];
    if (settings.recipients.notifyAdmin) query.push({ role: 'Admin', isActive: true });
    if (settings.recipients.notifyHr) query.push({ role: 'HR', isActive: true });
    const people = query.length
        ? await User.find({ $or: query }).select('_id fullName role isActive').lean()
        : [];
    people.forEach((person) => ids.add(String(person._id)));
    const explicit = [];
    if (settings.recipients.notifyResponsibleHr && user.hrResponsiblePerson) {
        explicit.push(user.hrResponsiblePerson._id || user.hrResponsiblePerson);
    }
    if (settings.recipients.notifySelectedHrUser && settings.recipients.selectedHrUserId) {
        explicit.push(settings.recipients.selectedHrUserId);
    }
    if (settings.recipients.notifyReportingManager && user.reportingPerson) {
        explicit.push(user.reportingPerson._id || user.reportingPerson);
    }
    if (explicit.length) {
        const extra = await User.find({ _id: { $in: explicit }, isActive: true }).select('_id fullName role isActive').lean();
        extra.forEach((person) => {
            if (!ids.has(String(person._id))) people.push(person);
            ids.add(String(person._id));
        });
    }
    return people.filter((person) => ids.has(String(person._id)) && String(person._id) !== String(user._id));
}

async function claimEmailSlot(key) {
    const existing = await Setting.findOne({ key: EMAIL_DEDUPE_KEY }).lean();
    const sent = Array.isArray(existing?.value) ? existing.value : [];
    if (sent.includes(key)) return false;
    const next = [...sent, key].slice(-400);
    await Setting.findOneAndUpdate(
        { key: EMAIL_DEDUPE_KEY },
        { $set: { value: next } },
        { upsert: true }
    );
    return true;
}

async function sendLegacyEmail(user, periodType, detail) {
    let recipients = null;
    const hiring = await Setting.findOne({ key: 'hiringNotificationEmails' }).lean();
    if (Array.isArray(hiring?.value) && hiring.value.length) recipients = hiring.value.join(',');
    else {
        const hr = await Setting.findOne({ key: 'hrNotificationEmails' }).lean();
        if (Array.isArray(hr?.value) && hr.value.length) recipients = hr.value.join(',');
    }
    if (!recipients) return;
    const subject = `Reminder: ${user.fullName}'s ${periodType} Period Ending Soon`;
    const html = `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
            <h2 style="color: #D32F2F;">Automated Reminder</h2>
            <p>${detail}</p>
            <ul>
                <li><strong>Employee Name:</strong> ${user.fullName}</li>
                <li><strong>Employee Code:</strong> ${user.employeeCode}</li>
            </ul>
            <p>Please take the necessary action in the admin panel.</p>
        </div>`;
    await sendEmail({ to: recipients, subject, html, isHREmail: true });
}

async function countSeries(seriesKey, recipientId) {
    const NewNotification = require('../models/NewNotification');
    return NewNotification.countDocuments({
        userId: recipientId,
        'metadata.seriesKey': seriesKey,
    });
}

async function sendMilestoneNotifications(user, record, settings) {
    if (!record?.ok) return;
    if (record.closed && settings.frequency.stopAfterCompletion) return;
    if (record.kind === 'internship' && user.internshipDecision === 'Converted' && settings.frequency.stopAfterConversion) return;
    if (record.kind === 'internship' && user.internshipDecision === 'Discontinued' && settings.frequency.stopAfterCompletion) return;
    const alerts = record.kind === 'internship' ? settings.internshipAlerts : settings.probationAlerts;
    const milestone = activeMilestone(
        record.reminderDaysLeft,
        alerts,
        settings.frequency.overdueEnabled
    );
    const todayKey = getISTDateString(new Date());
    const hrName = personName(user.hrResponsiblePerson) || 'HR';
    const vars = {
        employee_name: user.fullName,
        employee_id: user.employeeCode,
        department: user.department || '',
        designation: user.designation || '',
        end_date: record.finalEndKey,
        days_remaining: String(record.daysLeft),
        hr_name: hrName,
    };

    if (milestone) {
        const recipients = await resolveRecipients(user, settings);
        const bucket = occurrenceBucket(todayKey, settings.frequency.mode, settings.frequency.customIntervalDays);
        for (const recipient of recipients) {
            const seriesKey = `${user._id}:${record.kind}:${record.finalEndKey}:${milestone.id}:${recipient._id}`;
            const sent = await countSeries(seriesKey, recipient._id);
            if (sent >= settings.frequency.maxCount) continue;
            const dedupeKey = `${seriesKey}:${bucket}`;
            await NewNotificationService.createAndEmitNotification({
                message: renderTemplate(templateFor(record.kind, milestone.type, settings), vars),
                type: notificationTypeFor(record.kind, milestone.type),
                userId: recipient._id,
                userName: user.fullName,
                recipientType: 'user',
                category: 'admin',
                priority: milestone.type === 'overdue' ? 'high' : 'medium',
                navigationData: {
                    page: 'probation',
                    params: { tab: record.kind === 'internship' ? 'internship' : 'probation', focus: String(user._id) },
                },
                metadata: {
                    seriesKey,
                    lifecycle: record.kind,
                    milestone: milestone.id,
                    employeeId: String(user._id),
                    endDate: record.finalEndKey,
                },
                dedupeKey,
            });
        }
    }

    if (record.daysLeft > 0 && record.daysLeft <= 7 && !record.closed) {
        const emailKey = `email:${user._id}:${record.kind}:${record.finalEndKey}:${todayKey}`;
        const claimed = await claimEmailSlot(emailKey);
        if (claimed) {
            await sendLegacyEmail(
                user,
                record.kind === 'internship' ? 'Intern' : 'Probation',
                `Calculated end date: ${record.finalEndKey}. ${record.daysLeft} day(s) remaining.`
            );
        }
    }
}

async function acquireReminderLock() {
    const now = new Date();
    const until = new Date(now.getTime() + 20 * 60 * 1000);
    await Setting.updateOne(
        { key: LOCK_KEY },
        { $setOnInsert: { key: LOCK_KEY, value: { until: new Date(0) } } },
        { upsert: true }
    );
    const locked = await Setting.findOneAndUpdate(
        { key: LOCK_KEY, 'value.until': { $lte: now } },
        { $set: { 'value.until': until, 'value.owner': String(process.pid) } },
        { new: true }
    );
    return Boolean(locked);
}

async function releaseReminderLock() {
    await Setting.updateOne({ key: LOCK_KEY }, { $set: { 'value.until': new Date(0) } });
}

async function processLifecycleReminders() {
    const locked = await acquireReminderLock();
    if (!locked) {
        console.log('[CRON] Lifecycle reminders already running on another instance.');
        return { skipped: true };
    }
    try {
        const settings = await getSettings();
        const dayBasis = settings.frequency.dayBasis;
        const probationUsers = await attachPeople(await User.find({
            isActive: true,
            employmentStatus: 'Probation',
            probationDecision: { $nin: ['Confirmed', 'Unsuccessful'] },
        }).select(PEOPLE_SELECT).lean());
        const internUsers = await attachPeople(await User.find({
            isActive: true,
            employmentStatus: 'Intern',
            internshipDecision: { $nin: ['Completed', 'Discontinued', 'Converted'] },
        }).select(PEOPLE_SELECT).lean());

        for (const user of probationUsers) {
            try {
                const extension = await loadProbationExtensions(user);
                const record = computeProbation(user, { extension, dayBasis });
                await persistProbationSnapshot(user, record);
                await sendMilestoneNotifications(user, record, settings);
                await require('./tenureReviewService').maybeSendReviewAlert(user, record, settings);
            } catch (error) {
                console.error(`[CRON] Probation reminder failed for ${user.fullName}:`, error.message);
            }
        }
        for (const user of internUsers) {
            try {
                const extension = await loadInternshipExtensions(user);
                const record = computeInternship(user, {
                    leaveDays: extension.leaveDays,
                    absentExtensionDays: extension.absentExtensionDays,
                    dayBasis,
                });
                await persistInternshipSnapshot(user, record);
                await sendMilestoneNotifications(user, record, settings);
                await require('./tenureReviewService').maybeSendReviewAlert(user, record, settings);
            } catch (error) {
                console.error(`[CRON] Internship reminder failed for ${user.fullName}:`, error.message);
            }
        }
        await require('./tenureReviewService').deliverDueNotices();
        return { skipped: false };
    } finally {
        await releaseReminderLock();
    }
}

function istMinutesNow(now = new Date()) {
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    }).formatToParts(now);
    const hour = Number(parts.find((part) => part.type === 'hour')?.value || 0);
    const minute = Number(parts.find((part) => part.type === 'minute')?.value || 0);
    return (hour * 60) + minute;
}

function millisecondsUntilDelivery(deliveryTime, now = new Date()) {
    const [hour, minute] = String(deliveryTime || '09:00').split(':').map(Number);
    const target = (hour * 60) + minute;
    const current = istMinutesNow(now);
    const deltaMinutes = current <= target ? (target - current) : ((24 * 60) - current + target);
    return deltaMinutes * 60 * 1000;
}

async function applyProbationSettings(userId, input) {
    const user = await loadMutable(userId);
    if (input.employeeType && ['Intern', 'On-Role'].includes(input.employeeType)) {
        user.employeeType = input.employeeType;
    }
    if (input.probationStatus && ['None', 'On Probation', 'Permanent'].includes(input.probationStatus)) {
        user.probationStatus = input.probationStatus;
    }
    if (input.conversionDate && input.probationDurationMonths) {
        const joiningBefore = user.joiningDate;
        const startKey = requireDateKey(input.conversionDate, 'Conversion date');
        user.conversionDate = parseISTDate(startKey);
        user.probationStartDate = parseISTDate(startKey);
        user.probationDurationMonths = clampDuration(input.probationDurationMonths, DEFAULT_PROBATION_MONTHS);
        user.probationEndLocked = false;
        if (!input.probationStatus && input.employeeType === 'On-Role') user.probationStatus = 'On Probation';
        if (user.employmentStatus === 'Intern') {
            user.employmentStatus = 'Probation';
            user.employeeType = 'On-Role';
            user.internshipDecision = user.internshipDecision || 'Converted';
        }
        const record = computeProbation(user, { extension: { totalExtensionDays: 0 } });
        user.probationEndDate = parseISTDate(record.finalEndKey);
        user.joiningDate = joiningBefore;
    }
    await user.save();
    invalidateTrackerCache(user);
    return user;
}

module.exports = {
    COMPLETING_SOON_DAYS,
    DEFAULT_SETTINGS,
    ALLOWED_TEMPLATE_VARS,
    addCalendarMonths,
    addCalendarDays,
    diffCalendarDays,
    floorExtensionDays,
    countProbationExtensions,
    countInternshipLeaveDays,
    extensionEntriesFromAttendance,
    extensionEntriesFromLeaves,
    groupExtensionMonths,
    getExtensionDetail,
    computeProbation,
    computeInternship,
    lifecycleStatus,
    isProbationCandidate,
    isInternshipCandidate,
    activeMilestone,
    occurrenceBucket,
    invalidTemplateVariables,
    renderTemplate,
    validateSettings,
    mergeSettings,
    getSettings,
    saveSettings,
    invalidateTrackerCache,
    getTrackerCache,
    setTrackerCache,
    listProbation,
    listInternships,
    buildDashboardLifecycle,
    overlayAuthoritativeProbationDates,
    applyCreateDefaults,
    applyDurationUpdate,
    convertIntern,
    completeInternship,
    extendInternship,
    discontinueInternship,
    extendProbation,
    markProbationUnsuccessful,
    confirmEmployee,
    processLifecycleReminders,
    millisecondsUntilDelivery,
    applyProbationSettings,
    clampDuration,
};
