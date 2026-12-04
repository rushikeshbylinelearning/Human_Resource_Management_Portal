const {
    buildLeaveContentEditBody,
    validateLeaveStatusPatchBody,
    assertNotSelfLeaveDecision,
} = require('../leaveWorkflowGuard');

describe('Phase 2 leaveWorkflowGuard', () => {
    test('PUT rejects status field', () => {
        const result = buildLeaveContentEditBody({
            reason: 'updated',
            status: 'Approved',
        });
        expect(result.ok).toBe(false);
        expect(result.code).toBe('LEAVE_STATUS_VIA_PUT_FORBIDDEN');
    });

    test('PUT allows content fields only', () => {
        const result = buildLeaveContentEditBody({
            reason: 'flu',
            leaveType: 'Full Day',
            status: undefined,
            hackerField: 'nope',
        });
        expect(result.ok).toBe(true);
        expect(result.body).toEqual({ reason: 'flu', leaveType: 'Full Day' });
        expect(result.body.hackerField).toBeUndefined();
    });

    test('PATCH status maps to approve/reject permissions', () => {
        expect(validateLeaveStatusPatchBody({ status: 'Approved' }).decisionPermission).toBe('leave.approve');
        expect(validateLeaveStatusPatchBody({ status: 'Rejected', rejectionNotes: 'no' }).decisionPermission).toBe('leave.reject');
        expect(validateLeaveStatusPatchBody({ status: 'Pending' }).ok).toBe(false);
    });

    test('self-approval denied by default', () => {
        const denied = assertNotSelfLeaveDecision({
            actorId: 'user-1',
            leaveEmployeeId: 'user-1',
        });
        expect(denied.ok).toBe(false);
        expect(denied.code).toBe('LEAVE_SELF_APPROVAL_DENIED');
    });

    test('self-approval allowed when flag set', () => {
        expect(
            assertNotSelfLeaveDecision({
                actorId: 'user-1',
                leaveEmployeeId: 'user-1',
                allowSelfApproval: true,
            }).ok
        ).toBe(true);
    });

    test('other employee decisions allowed', () => {
        expect(
            assertNotSelfLeaveDecision({
                actorId: 'hr-1',
                leaveEmployeeId: 'user-9',
            }).ok
        ).toBe(true);
    });
});
