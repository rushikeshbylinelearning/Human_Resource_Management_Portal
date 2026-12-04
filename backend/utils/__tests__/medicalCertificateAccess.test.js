const {
    extractMedicalCertificateFileId,
    assertCanViewMedicalCertificate,
} = require('../medicalCertificateAccess');

const FILE_ID = '507f1f77bcf86cd799439011';

describe('P0.3 medicalCertificateAccess', () => {
    test('extracts ObjectId from raw id and URLs', () => {
        expect(extractMedicalCertificateFileId(FILE_ID)).toBe(FILE_ID);
        expect(
            extractMedicalCertificateFileId(`https://example.com/medical-certificates/${FILE_ID}`)
        ).toBe(FILE_ID);
        expect(
            extractMedicalCertificateFileId(`/api/leaves/medical-certificates/${FILE_ID}`)
        ).toBe(FILE_ID);
        expect(extractMedicalCertificateFileId('not-an-id')).toBe(null);
    });

    test('owner via metadata can view', () => {
        const result = assertCanViewMedicalCertificate({
            requesterId: 'user-1',
            requesterRole: 'Employee',
            fileDoc: { metadata: { employeeId: 'user-1' } },
            leaveOwnedByRequester: null,
        });
        expect(result.ok).toBe(true);
        expect(result.reason).toBe('owner_metadata');
    });

    test('owner via leave record can view', () => {
        const result = assertCanViewMedicalCertificate({
            requesterId: 'user-2',
            requesterRole: 'Employee',
            fileDoc: { metadata: { employeeId: 'someone-else' } },
            leaveOwnedByRequester: { _id: 'leave-1' },
        });
        expect(result.ok).toBe(true);
        expect(result.reason).toBe('owner_leave');
    });

    test('Admin and HR can view others', () => {
        for (const role of ['Admin', 'HR']) {
            expect(
                assertCanViewMedicalCertificate({
                    requesterId: 'admin-1',
                    requesterRole: role,
                    fileDoc: { metadata: { employeeId: 'user-9' } },
                    leaveOwnedByRequester: null,
                }).ok
            ).toBe(true);
        }
    });

    test('other employees are denied', () => {
        const result = assertCanViewMedicalCertificate({
            requesterId: 'user-3',
            requesterRole: 'Employee',
            fileDoc: { metadata: { employeeId: 'user-9' } },
            leaveOwnedByRequester: null,
        });
        expect(result.ok).toBe(false);
        expect(result.status).toBe(403);
    });

    test('missing file is 404', () => {
        const result = assertCanViewMedicalCertificate({
            requesterId: 'user-1',
            requesterRole: 'Admin',
            fileDoc: null,
            leaveOwnedByRequester: null,
        });
        expect(result.ok).toBe(false);
        expect(result.status).toBe(404);
    });
});
