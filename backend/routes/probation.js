// Probation and internship tracker API.
// Date math lives in employmentLifecycleService. This file only authorizes and shapes HTTP.

const express = require('express');
const authenticateToken = require('../middleware/authenticateToken');
const User = require('../models/User');
const lifecycle = require('../services/employmentLifecycleService');
const tenureReview = require('../services/tenureReviewService');
const { requireFinePermission, requireAnyFinePermission } = require('../middleware/requireFinePermission');
const { isLegacyAdminOrHr } = require('../rbac/enforceGate');

const router = express.Router();

/** Coarse gate for dual-run: legacy Admin|HR OR fine permission when seeded. */
function requireHr(req, res, next) {
    if (isLegacyAdminOrHr(req.user?.role)) {
        return next();
    }
    return res.status(403).json({ error: 'Access denied' });
}

function sendError(res, error, fallback) {
    const status = error.statusCode || error.status || 500;
    if (status >= 500) console.error('[probation]', error);
    return res.status(status).json({ error: error.statusCode || error.status ? error.message : fallback });
}

router.get('/tracker', authenticateToken, requireHr, requireFinePermission('probation.view'), async (req, res) => {
    try {
        const cached = lifecycle.getTrackerCache('probation_tracker');
        if (cached) return res.json(cached);
        const employees = await lifecycle.listProbation({ persist: true });
        const result = { employees, totalCount: employees.length };
        lifecycle.setTrackerCache('probation_tracker', result);
        return res.json(result);
    } catch (error) {
        return sendError(res, error, 'Failed to fetch probation tracker data');
    }
});

router.get('/internships', authenticateToken, requireHr, requireFinePermission('probation.view'), async (req, res) => {
    try {
        const cached = lifecycle.getTrackerCache('internship_tracker');
        if (cached) return res.json(cached);
        const interns = await lifecycle.listInternships({ persist: true });
        const result = { interns, totalCount: interns.length };
        lifecycle.setTrackerCache('internship_tracker', result);
        return res.json(result);
    } catch (error) {
        return sendError(res, error, 'Failed to fetch internship tracker data');
    }
});

router.get('/summary', authenticateToken, requireHr, requireFinePermission('probation.view'), async (req, res) => {
    try {
        const summary = await lifecycle.buildDashboardLifecycle();
        return res.json(summary);
    } catch (error) {
        return sendError(res, error, 'Failed to fetch lifecycle summary');
    }
});

router.get('/settings', authenticateToken, requireHr, requireFinePermission('probation.view'), async (req, res) => {
    try {
        const settings = await lifecycle.getSettings();
        return res.json(settings);
    } catch (error) {
        return sendError(res, error, 'Failed to fetch lifecycle settings');
    }
});

router.put('/settings', authenticateToken, requireHr, requireFinePermission('probation.settings.configure'), async (req, res) => {
    try {
        const settings = await lifecycle.saveSettings(req.body || {});
        return res.json(settings);
    } catch (error) {
        return sendError(res, error, 'Failed to save lifecycle settings');
    }
});

router.get('/assignees', authenticateToken, requireHr, requireFinePermission('probation.view'), async (req, res) => {
    try {
        const people = await User.find({ isActive: true, role: { $in: ['Admin', 'HR', 'Employee', 'Operations'] } })
            .select('fullName employeeCode role department')
            .sort({ fullName: 1 })
            .lean();
        return res.json(people);
    } catch (error) {
        return sendError(res, error, 'Failed to fetch assignees');
    }
});

router.get('/history/:id', authenticateToken, requireHr, requireFinePermission('probation.view'), async (req, res) => {
    try {
        const kind = req.query.kind === 'internship' ? 'internship' : 'probation';
        const detail = await lifecycle.getExtensionDetail(req.params.id, kind);
        return res.json(detail);
    } catch (error) {
        return sendError(res, error, 'Failed to fetch lifecycle history');
    }
});

function action(handler) {
    return async (req, res) => {
        try {
            const result = await handler(req);
            return res.json(result);
        } catch (error) {
            return sendError(res, error, 'Lifecycle action failed');
        }
    };
}

router.post('/internships/:id/convert', authenticateToken, requireHr, requireFinePermission('probation.internship.manage'), action((req) => (
    lifecycle.convertIntern(req.params.id, req.body || {}, req.user.userId)
)));

router.post('/internships/:id/complete', authenticateToken, requireHr, requireFinePermission('probation.internship.manage'), action((req) => (
    lifecycle.completeInternship(req.params.id, req.body || {}, req.user.userId)
)));

router.post('/internships/:id/extend', authenticateToken, requireHr, requireAnyFinePermission(['probation.extend', 'probation.internship.manage']), action((req) => (
    lifecycle.extendInternship(req.params.id, req.body || {}, req.user.userId)
)));

router.post('/internships/:id/discontinue', authenticateToken, requireHr, requireFinePermission('probation.internship.manage'), action((req) => (
    lifecycle.discontinueInternship(req.params.id, req.body || {}, req.user.userId)
)));

router.post('/employees/:id/confirm', authenticateToken, requireHr, requireFinePermission('probation.manage'), action((req) => (
    lifecycle.confirmEmployee({
        userId: req.params.id,
        effectiveDate: req.body?.effectiveDate,
        note: req.body?.note,
        documentId: req.body?.documentId,
        actorId: req.user.userId,
    })
)));

router.post('/employees/:id/extend', authenticateToken, requireHr, requireFinePermission('probation.extend'), action((req) => (
    lifecycle.extendProbation(req.params.id, req.body || {}, req.user.userId)
)));

router.post('/employees/:id/unsuccessful', authenticateToken, requireHr, requireFinePermission('probation.manage'), action((req) => (
    lifecycle.markProbationUnsuccessful(req.params.id, req.body || {}, req.user.userId)
)));

router.get('/review/:id', authenticateToken, async (req, res) => {
    try {
        await tenureReview.assertCanReview(req.user, req.params.id);
        return res.json(await tenureReview.buildTenureReview(req.params.id));
    } catch (error) {
        return sendError(res, error, 'Failed to load the tenure review');
    }
});

router.post('/review/:id/decide', authenticateToken, async (req, res) => {
    try {
        const result = await tenureReview.decide(req.params.id, req.body || {}, req.user);
        return res.json(result);
    } catch (error) {
        return sendError(res, error, 'The tenure decision could not be saved');
    }
});

router.patch('/review/:id/schedules/:noticeId', authenticateToken, async (req, res) => {
    try {
        const notice = await tenureReview.updateSchedule(req.params.id, req.params.noticeId, req.body || {}, req.user);
        return res.json(notice);
    } catch (error) {
        return sendError(res, error, 'The scheduled notification could not be updated');
    }
});

module.exports = router;
