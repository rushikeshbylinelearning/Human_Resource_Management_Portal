const mongoose = require('mongoose');

/**
 * Immutable authorization / privilege audit trail (create-only via service).
 * No update/delete APIs should be exposed for this collection.
 */
const authorizationAuditLogSchema = new mongoose.Schema(
    {
        actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
        actorEmail: { type: String, default: '' },
        action: { type: String, required: true, index: true },
        targetType: { type: String, default: '' },
        targetId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
        before: { type: mongoose.Schema.Types.Mixed, default: null },
        after: { type: mongoose.Schema.Types.Mixed, default: null },
        permissionKeys: { type: [String], default: [] },
        ip: { type: String, default: '' },
        userAgent: { type: String, default: '' },
        requestId: { type: String, default: '' },
        metadata: { type: mongoose.Schema.Types.Mixed, default: null },
    },
    {
        timestamps: { createdAt: true, updatedAt: false },
        versionKey: false,
    }
);

authorizationAuditLogSchema.index({ createdAt: -1 });
authorizationAuditLogSchema.index({ action: 1, createdAt: -1 });

module.exports = mongoose.model('AuthorizationAuditLog', authorizationAuditLogSchema);
