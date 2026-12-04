/**
 * Read-only reconciliation report for lifecycle dates.
 * Prints gaps. Does not update joining dates or any other field.
 *
 * Usage: node scripts/lifecycle-reconcile-dry-run.js
 */
require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('../db');
const User = require('../models/User');
const { computeProbation, computeInternship } = require('../services/employmentLifecycleService');

function key(value) {
    if (!value) return '';
    return new Date(value).toISOString().slice(0, 10);
}

async function main() {
    await connectDB();
    const users = await User.find({
        employmentStatus: { $in: ['Intern', 'Probation', 'Permanent'] },
    }).select('fullName employeeCode employmentStatus joiningDate probationStartDate probationEndDate probationDurationMonths internshipStartDate internshipEndDate internshipDurationMonths internshipDecision probationDecision').lean();

    const lines = [];
    for (const user of users) {
        if (user.employmentStatus === 'Probation' || user.probationStartDate) {
            const calculated = computeProbation(user, { extension: { totalExtensionDays: 0 } });
            if (calculated.ok && user.probationEndDate && key(user.probationEndDate) !== calculated.finalEndKey) {
                lines.push(`${user.employeeCode} probation stored ${key(user.probationEndDate)} base-calc ${calculated.finalEndKey} (attendance extensions are not applied in this report)`);
            }
            if (!user.probationStartDate) {
                lines.push(`${user.employeeCode} probation has no start date; calculator falls back to joining ${key(user.joiningDate)}`);
            }
        }
        if (user.employmentStatus === 'Intern') {
            const calculated = computeInternship(user, { leaveDays: 0 });
            if (calculated.ok && !user.internshipDurationMonths) {
                lines.push(`${user.employeeCode} internship duration is blank; calculator uses 3 months and does not write it`);
            }
        }
    }
    console.log(lines.length ? lines.join('\n') : 'No lifecycle date gaps found.');
    console.log(`Reviewed ${users.length} employees. No records were modified.`);
    await mongoose.disconnect();
}

main().catch(async (error) => {
    console.error(error);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
});
