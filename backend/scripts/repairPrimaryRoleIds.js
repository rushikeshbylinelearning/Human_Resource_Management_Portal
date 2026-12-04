/**
 * Heal users whose legacy `role` string and `primaryRoleId` disagree.
 *   node scripts/repairPrimaryRoleIds.js
 *   node scripts/repairPrimaryRoleIds.js --dry-run
 */
require('dotenv').config();
const mongoose = require('mongoose');

(async () => {
    const dryRun = process.argv.includes('--dry-run');
    await mongoose.connect(process.env.MONGO_URI || process.env.MONGODB_URI);
    const User = require('../models/User');
    const Role = require('../models/Role');
    const { LEGACY_ROLE_TO_SLUG } = require('../rbac/roleTemplates');

    const roles = await Role.find({ isActive: { $ne: false } }).select('_id slug').lean();
    const bySlug = new Map(roles.map((r) => [r.slug, r._id]));

    const users = await User.find({}).select('_id fullName email role primaryRoleId').lean();
    let fixed = 0;
    for (const user of users) {
        const slug = LEGACY_ROLE_TO_SLUG[user.role];
        if (!slug) continue;
        const expectedId = bySlug.get(slug);
        if (!expectedId) continue;
        if (user.primaryRoleId && String(user.primaryRoleId) === String(expectedId)) continue;

        console.log(
            `${dryRun ? '[dry-run] ' : ''}Fix ${user.fullName || user.email}: role=${user.role} ` +
            `primaryRoleId ${user.primaryRoleId || 'null'} → ${expectedId} (${slug})`
        );
        if (!dryRun) {
            await User.updateOne(
                { _id: user._id },
                { $set: { primaryRoleId: expectedId }, $inc: { permissionVersion: 1 } }
            );
        }
        fixed += 1;
    }

    console.log(`${dryRun ? 'Would fix' : 'Fixed'} ${fixed} user(s).`);
    await mongoose.disconnect();
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
