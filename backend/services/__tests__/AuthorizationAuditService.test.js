const { redactSnapshot, REDACTED } = require('../AuthorizationAuditService');

describe('Phase 1 AuthorizationAuditService redaction', () => {
    test('redacts password and identity fields', () => {
        const redacted = redactSnapshot({
            password: 'secret',
            passwordHash: 'hash',
            identityDetails: { aadhaarNumber: '1234' },
            role: 'HR',
        });
        expect(redacted.password).toBe(REDACTED);
        expect(redacted.passwordHash).toBe(REDACTED);
        expect(redacted.identityDetails).toBe(REDACTED);
        expect(redacted.role).toBe('HR');
    });
});
