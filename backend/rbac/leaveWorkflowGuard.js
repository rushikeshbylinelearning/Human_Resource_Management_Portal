/**
 * Phase 2 leave workflow security — always enforced (not gated by RBAC_ENFORCE).
 * Status changes must use PATCH; PUT is content-edit only.
 */

const CONTENT_EDIT_FIELDS = Object.freeze([
    'employee',
    'requestType',
    'leaveType',
    'leaveDates',
    'alternateDate',
    'reason',
    'createdAt',
    'dayTypeAllocations',
]);

const STATUS_PATCH_FIELDS = Object.freeze(['status', 'rejectionNotes', 'overrideReason']);

/**
 * Build PUT body for content edit. Strips status and unknown fields.
 * @returns {{ ok: true, body: object } | { ok: false, status: number, error: string, code: string }}
 */
function buildLeaveContentEditBody(reqBody = {}) {
    if (reqBody.status !== undefined) {
        return {
            ok: false,
            status: 400,
            error: 'Status changes must use PATCH /admin/leaves/:id/status (approve/reject).',
            code: 'LEAVE_STATUS_VIA_PUT_FORBIDDEN',
        };
    }

    const body = {};
    for (const field of CONTENT_EDIT_FIELDS) {
        if (reqBody[field] !== undefined) body[field] = reqBody[field];
    }
    return { ok: true, body };
}

/**
 * Validate PATCH status body.
 */
function validateLeaveStatusPatchBody(reqBody = {}) {
    const status = reqBody.status;
    if (!['Approved', 'Rejected'].includes(status)) {
        return {
            ok: false,
            status: 400,
            error: 'Invalid status provided.',
            code: 'LEAVE_INVALID_STATUS',
        };
    }
    const body = {};
    for (const field of STATUS_PATCH_FIELDS) {
        if (reqBody[field] !== undefined) body[field] = reqBody[field];
    }
    return { ok: true, body, decisionPermission: status === 'Approved' ? 'leave.approve' : 'leave.reject' };
}

/**
 * Default: deny self-approval/rejection unless explicitly allowed.
 * @param {object} opts
 * @param {string} opts.actorId
 * @param {string|object} opts.leaveEmployeeId
 * @param {boolean} [opts.allowSelfApproval]
 */
function assertNotSelfLeaveDecision({ actorId, leaveEmployeeId, allowSelfApproval = false }) {
    if (allowSelfApproval) return { ok: true };
    const employeeId = leaveEmployeeId?._id || leaveEmployeeId;
    if (actorId && employeeId && String(actorId) === String(employeeId)) {
        return {
            ok: false,
            status: 403,
            error: 'You cannot approve or reject your own leave request.',
            code: 'LEAVE_SELF_APPROVAL_DENIED',
        };
    }
    return { ok: true };
}

module.exports = {
    CONTENT_EDIT_FIELDS,
    STATUS_PATCH_FIELDS,
    buildLeaveContentEditBody,
    validateLeaveStatusPatchBody,
    assertNotSelfLeaveDecision,
};
