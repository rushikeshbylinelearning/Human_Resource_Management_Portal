/**
 * Phase 0: authorize medical certificate download.
 * Own access via GridFS metadata / leave ownership; Admin|HR may view others (temporary until RBAC).
 */

const OBJECT_ID_RE = /^[a-fA-F0-9]{24}$/;

/**
 * Extract a GridFS ObjectId string from a stored medicalCertificate URL or raw id.
 * @param {string} value
 * @returns {string|null}
 */
function extractMedicalCertificateFileId(value) {
    if (!value || typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (OBJECT_ID_RE.test(trimmed)) return trimmed;

    try {
        const asUrl = trimmed.includes('://') ? new URL(trimmed) : null;
        const path = asUrl ? asUrl.pathname : trimmed;
        const parts = path.split('/').filter(Boolean);
        const last = parts[parts.length - 1];
        if (last && OBJECT_ID_RE.test(last)) return last;
        // Strip query/hash remnants
        const bare = (last || '').split('?')[0].split('#')[0];
        if (OBJECT_ID_RE.test(bare)) return bare;
    } catch {
        // fall through
    }

    const match = trimmed.match(/([a-fA-F0-9]{24})(?:\?|#|$)/);
    return match ? match[1] : null;
}

/**
 * @param {object} params
 * @param {string} params.requesterId
 * @param {string} params.requesterRole
 * @param {object|null} params.fileDoc - GridFS files collection doc with metadata.employeeId
 * @param {object|null} params.leaveOwnedByRequester - LeaveRequest lean doc if requester owns a leave referencing this file
 * @returns {{ ok: true, reason: string } | { ok: false, status: number, error: string }}
 */
function assertCanViewMedicalCertificate({
    requesterId,
    requesterRole,
    fileDoc,
    leaveOwnedByRequester,
}) {
    if (!fileDoc) {
        return { ok: false, status: 404, error: 'File not found.' };
    }

    const ownerId = fileDoc.metadata?.employeeId != null
        ? String(fileDoc.metadata.employeeId)
        : null;

    if (ownerId && String(requesterId) === ownerId) {
        return { ok: true, reason: 'owner_metadata' };
    }

    if (leaveOwnedByRequester) {
        return { ok: true, reason: 'owner_leave' };
    }

    if (['Admin', 'HR'].includes(requesterRole)) {
        return { ok: true, reason: 'admin_or_hr' };
    }

    return {
        ok: false,
        status: 403,
        error: 'Access denied.',
    };
}

module.exports = {
    OBJECT_ID_RE,
    extractMedicalCertificateFileId,
    assertCanViewMedicalCertificate,
};
