/**
 * Create-only authorization audit writer with sensitive-field redaction.
 */

const AuthorizationAuditLog = require('../models/AuthorizationAuditLog');

const REDACTED = '[REDACTED]';
const SENSITIVE_KEY_RE = /password|passwordHash|token|refresh|secret|authorization|cookie|aadhaar|pan|accountNumber|medicalCertificate|identityDetails/i;

function redactValue(key, value, depth = 0) {
    if (depth > 4) return '[TRUNCATED]';
    if (SENSITIVE_KEY_RE.test(String(key || ''))) return REDACTED;
    if (value == null) return value;
    if (Array.isArray(value)) {
        return value.slice(0, 50).map((item, idx) => redactValue(String(idx), item, depth + 1));
    }
    if (typeof value === 'object') {
        const out = {};
        for (const [k, v] of Object.entries(value)) {
            out[k] = redactValue(k, v, depth + 1);
        }
        return out;
    }
    if (typeof value === 'string' && value.length > 500) {
        return `${value.slice(0, 500)}…`;
    }
    return value;
}

function redactSnapshot(snapshot) {
    if (snapshot == null) return snapshot;
    return redactValue('root', snapshot);
}

async function recordAuthorizationAudit({
    actorId = null,
    actorEmail = '',
    action,
    targetType = '',
    targetId = null,
    before = null,
    after = null,
    permissionKeys = [],
    ip = '',
    userAgent = '',
    requestId = '',
    metadata = null,
}) {
    if (!action) return null;
    try {
        return await AuthorizationAuditLog.create({
            actorId,
            actorEmail,
            action,
            targetType,
            targetId,
            before: redactSnapshot(before),
            after: redactSnapshot(after),
            permissionKeys,
            ip,
            userAgent,
            requestId,
            metadata: redactSnapshot(metadata),
        });
    } catch (error) {
        console.error('[AuthorizationAuditService] Failed to write audit log:', error.message);
        return null;
    }
}

module.exports = {
    REDACTED,
    redactSnapshot,
    recordAuthorizationAudit,
};
