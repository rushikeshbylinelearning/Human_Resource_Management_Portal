/**
 * Seed system Role documents and backfill User.primaryRoleId from legacy role.
 *
 * Usage:
 *   node scripts/seedRbacRoles.js
 *   node scripts/seedRbacRoles.js --dry-run
 *
 * Safe to re-run (upsert by slug). Does not remove custom roles.
 */

require('dotenv').config();
const mongoose = require('mongoose');
const Role = require('../models/Role');
const User = require('../models/User');
const Setting = require('../models/Setting');
const {
    CATALOGUE_VERSION,
    ADMIN_PERMISSION_SET_VERSION,
    SYSTEM_ROLE_TEMPLATES,
    LEGACY_ROLE_TO_SLUG,
} = require('../rbac/roleTemplates');

const dryRun = process.argv.includes('--dry-run');

async function upsertSystemRoles() {
    const roleIdsBySlug = {};
    for (const template of Object.values(SYSTEM_ROLE_TEMPLATES)) {
        if (dryRun) {
            console.log(`[dry-run] Would ensure role ${template.slug} (${template.permissions.length} permissions)`);
            roleIdsBySlug[template.slug] = `dry-run-${template.slug}`;
            continue;
        }

        const existing = await Role.findOne({ slug: template.slug });
        if (existing) {
            // Keep admin-edited permission bags; refresh metadata only
            existing.name = template.name;
            existing.description = template.description;
            existing.isSystem = true;
            existing.isActive = true;
            existing.protectFromLockout = Boolean(template.protectFromLockout);
            existing.catalogueVersion = CATALOGUE_VERSION;
            if (template.adminPermissionSetVersion != null) {
                existing.adminPermissionSetVersion = template.adminPermissionSetVersion;
            }
            await existing.save();
            roleIdsBySlug[template.slug] = existing._id;
            console.log(`Kept role ${template.slug} (${(existing.permissions || []).length} permissions — not overwritten)`);
            continue;
        }

        const role = await Role.create({
            name: template.name,
            slug: template.slug,
            description: template.description,
            permissions: [...template.permissions],
            isSystem: true,
            isActive: true,
            protectFromLockout: Boolean(template.protectFromLockout),
            catalogueVersion: CATALOGUE_VERSION,
            adminPermissionSetVersion: template.adminPermissionSetVersion || null,
        });
        roleIdsBySlug[template.slug] = role._id;
        console.log(`Created role ${template.slug} (${role.permissions.length} permissions)`);
    }
    return roleIdsBySlug;
}

async function backfillUsers(roleIdsBySlug) {
    const users = await User.find({}).select('_id role primaryRoleId email employeeCode').lean();
    let updated = 0;
    let skipped = 0;
    let missing = 0;

    for (const user of users) {
        const slug = LEGACY_ROLE_TO_SLUG[user.role] || 'employee';
        const roleId = roleIdsBySlug[slug];
        if (!roleId) {
            missing += 1;
            console.warn(`No role id for slug=${slug} user=${user.email}`);
            continue;
        }

        if (user.primaryRoleId && String(user.primaryRoleId) === String(roleId)) {
            skipped += 1;
            continue;
        }

        if (dryRun) {
            console.log(`[dry-run] Would set primaryRoleId=${slug} for ${user.email}`);
            updated += 1;
            continue;
        }

        await User.updateOne(
            { _id: user._id },
            {
                $set: {
                    primaryRoleId: roleId,
                },
                $inc: { permissionVersion: 1 },
            }
        );
        updated += 1;
    }

    return { total: users.length, updated, skipped, missing };
}

async function writeSettings() {
    if (dryRun) {
        console.log('[dry-run] Would set rbac.catalogueVersion / rbac.adminPermissionSetVersion');
        return;
    }
    await Setting.findOneAndUpdate(
        { key: 'rbac.catalogueVersion' },
        { $set: { value: CATALOGUE_VERSION } },
        { upsert: true }
    );
    await Setting.findOneAndUpdate(
        { key: 'rbac.adminPermissionSetVersion' },
        { $set: { value: ADMIN_PERMISSION_SET_VERSION } },
        { upsert: true }
    );
}

async function main() {
    const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
    if (!uri) {
        console.error('MONGODB_URI is required');
        process.exit(1);
    }

    await mongoose.connect(uri);
    console.log(`Connected. dryRun=${dryRun}`);

    const roleIdsBySlug = await upsertSystemRoles();
    const backfill = await backfillUsers(roleIdsBySlug);
    await writeSettings();

    console.log('Backfill summary:', backfill);
    console.log('Done.');
    await mongoose.disconnect();
}

main().catch(async (error) => {
    console.error(error);
    try { await mongoose.disconnect(); } catch (_) { /* ignore */ }
    process.exit(1);
});
