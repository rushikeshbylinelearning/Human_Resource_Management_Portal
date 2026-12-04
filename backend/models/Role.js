const mongoose = require('mongoose');

const roleSchema = new mongoose.Schema(
    {
        name: { type: String, required: true, trim: true },
        slug: {
            type: String,
            required: true,
            trim: true,
            lowercase: true,
            unique: true,
            index: true,
        },
        description: { type: String, default: '' },
        permissions: {
            type: [String],
            default: [],
        },
        isSystem: { type: Boolean, default: false },
        isActive: { type: Boolean, default: true },
        protectFromLockout: { type: Boolean, default: false },
        catalogueVersion: { type: Number, default: 1 },
        adminPermissionSetVersion: { type: Number, default: null },
        createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    },
    { timestamps: true }
);

roleSchema.index({ name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

module.exports = mongoose.model('Role', roleSchema);
