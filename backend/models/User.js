// backend/models/User.js
const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  employeeCode: { type: String, required: true, unique: true },
  fullName: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true },
  role: {
    type: String,
    enum: [
      'Admin',
      'HR',
      'Employee',
      'Intern',
      'Operations Intern',
      'Management Intern',
      'HR Intern',
      'Operations',
    ],
    default: 'Employee',
  },
  authMethod: { type: String, enum: ['local', 'SSO'], default: 'local' },
  domain: { type: String },
  designation: { type: String },
  department: { type: String },
  joiningDate: { type: Date, required: true },
  isActive: { type: Boolean, default: true },
  accountLocked: { type: Boolean, default: false },
  lockedReason: { type: String },
  lockedAt: { type: Date },
  unlockedAt: { type: Date },
  unlockedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  shiftGroup: { type: mongoose.Schema.Types.ObjectId, ref: 'Shift' },
  profileImageUrl: { type: String, default: '' }, 
  alternateSaturdayPolicy: {
    type: String,
    enum: ['Week 1 & 3 Off', 'Week 2 & 4 Off', 'All Saturdays Working', 'All Saturdays Off'],
    default: 'All Saturdays Working'
  },
  employmentStatus: {
    type: String,
    enum: ['Intern', 'Probation', 'Permanent'],
    default: 'Probation'
  },
  // --- PROBATION TRACKING FIELDS ---
  employeeType: { 
    type: String, 
    enum: ['Intern', 'On-Role'], 
    default: 'On-Role' 
  },
  probationStatus: { 
    type: String, 
    enum: ['None', 'On Probation', 'Permanent'], 
    default: 'None' 
  },
  probationStartDate: { type: Date, default: null },
  probationEndDate: { type: Date, default: null },
  probationDurationMonths: { type: Number, default: null },
  confirmationDate: { type: Date, default: null }, // Set when moved to Permanent
  conversionDate: { type: Date, default: null }, // Date when intern was converted to on-role
  // Leave balances for permanent employees: 6 sick, 6 casual, 10 planned (paid)
  // Note: These defaults apply to new users. For permanent employees, balances should be:
  // - sick: 6 days
  // - casual: 6 days  
  // - paid: 10 days (for planned leaves)
  leaveBalances: {
    sick: { type: Number, default: 6 },
    casual: { type: Number, default: 6 },
    paid: { type: Number, default: 10 }
  },
  leaveEntitlements: {
    sick: { type: Number, default: 6 },
    casual: { type: Number, default: 6 },
    paid: { type: Number, default: 10 }
  },
  // Tracks the one-time prorated leave allotment applied at Probation->Permanent confirmation.
  // "year" scopes this to the confirmation calendar year ONLY. LeaveAccrualService checks
  // `probationConfirmation.year === <accrual year>` before using proratedEntitlements as a cap.
  // In any other year this field is simply ignored — no reset job needed, no mutation of
  // leaveEntitlements, self-expiring by design.
  probationConfirmation: {
    year: { type: Number, default: null },
    month: { type: Number, default: null }, // 1-12, confirmation month
    proratedEntitlements: {
      sick: { type: Number, default: null },
      casual: { type: Number, default: null },
      paid: { type: Number, default: null }
    },
    appliedAt: { type: Date, default: null }
  },
  internshipDurationMonths: { 
    type: Number, 
    default: null 
  },
  // Optional lifecycle dates. Null means "use the legacy fallback" (joining date + default duration).
  // joiningDate is never rewritten by conversion or confirmation.
  internshipStartDate: { type: Date, default: null },
  internshipEndDate: { type: Date, default: null },
  internshipOriginalEndDate: { type: Date, default: null },
  internshipEndLocked: { type: Boolean, default: false },
  internshipDecision: { type: String, default: null },
  internshipCompletedAt: { type: Date, default: null },
  internshipDiscontinuedAt: { type: Date, default: null },
  probationEndLocked: { type: Boolean, default: false },
  probationOriginalEndDate: { type: Date, default: null },
  probationDecision: { type: String, default: null },
  probationUnsuccessfulAt: { type: Date, default: null },
  hrResponsiblePerson: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  hrIntern: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    set: (value) => (value === '' || value === undefined ? null : value),
  },
  mentor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  lifecycleReview: {
    kind: { type: String, default: null },
    endKey: { type: String, default: null },
    status: { type: String, default: null },
    remarks: { type: String, default: '' },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    at: { type: Date, default: null },
  },
  scheduledLifecycleNotices: {
    type: [{
      id: { type: String },
      kind: { type: String },
      endKey: { type: String },
      noticeType: { type: String },
      message: { type: String },
      scheduledAt: { type: Date },
      timezone: { type: String, default: 'Asia/Kolkata' },
      status: { type: String, default: 'Scheduled' },
      attempts: { type: Number, default: 0 },
      createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      deliveredAt: { type: Date, default: null },
      failureReason: { type: String, default: '' },
      recipientId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    }],
    default: [],
  },
  confirmationWelcomeSentAt: { type: Date, default: null },
  lifecycleHistory: {
    type: [{
      action: { type: String },
      at: { type: Date },
      by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      byName: { type: String },
      note: { type: String },
      previousEndDate: { type: String },
      newEndDate: { type: String },
      metadata: { type: mongoose.Schema.Types.Mixed },
    }],
    default: [],
  },
  workingDays: {
    type: [String],
    enum: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    default: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
  },
  
  // --- ONBOARDING & COMPLIANCE FIELDS ---
  // These fields are permanent for audit purposes and must never be deleted.
  // Auto-enrollment applies only to users created on/after ONBOARDING_FEATURE_START_DATE
  // (see onboardingController). Pre-feature employees are skipped unless admin-forced.
  onboarding: {
    // True once the entire onboarding sequence is fully completed
    completed: { type: Boolean, default: false },
    // True once the employee has completed first login (policy popup has been shown)
    firstLoginCompleted: { type: Boolean, default: false },
    // Policy acceptance details
    policyAccepted: { type: Boolean, default: false },
    policyAcceptedAt: { type: Date, default: null },
    policyVersionAccepted: { type: String, default: null },
    // Reference to the PolicyAcceptanceLog record for this onboarding
    policyAcceptanceLogId: { type: mongoose.Schema.Types.ObjectId, ref: 'PolicyAcceptanceLog', default: null },
    // Application walkthrough
    tourCompleted: { type: Boolean, default: false },
    tourCompletedAt: { type: Date, default: null },
    // Assigned guided tour for existing employees (without full onboarding reset)
    tourRequired: { type: Boolean, default: false },
    tourAssignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    tourAssignedAt: { type: Date, default: null },
    // Profile completion deadline (7 days from joining date)
    profileCompletionDeadline: { type: Date, default: null },
    profileCompleted: { type: Boolean, default: false },
    profileCompletedAt: { type: Date, default: null },
    // Induction policy visibility (hide after 7 days — audit data kept forever)
    inductionExpiryDate: { type: Date, default: null },
    // Admin can manually force an existing employee through onboarding
    forcedOnboardingBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    forcedOnboardingAt: { type: Date, default: null },
  },

  // --- PERSONAL & IDENTITY DETAILS ---
  personalDetails: {
    type: Object,
    default: {}
  },
  
  identityDetails: {
    type: Object,
    default: {}
  },
  
  // --- REPORTING PERSON ---
  reportingPerson: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    set: function(value) {
      // Convert empty string to null
      if (value === '' || value === undefined) {
        return null;
      }
      return value;
    }
  },
  
  // --- FEATURE PERMISSIONS ---
  featurePermissions: {
    // Core feature toggles
    leaves: { type: Boolean, default: true },
    breaks: { type: Boolean, default: true },
    extraFeatures: { type: Boolean, default: false },
    
    // Break management - Time-based restrictions
    maxBreaks: { type: Number, default: 999, min: 0 }, // Effectively unlimited
    breakAfterHours: { type: Number, default: 0, min: 0 }, // Can take break immediately
    
    // Break time windows - New time-based restrictions
    breakWindows: [{
      type: { 
        type: String, 
        enum: ['Paid', 'Unpaid', 'Extra'], // <-- MODIFIED ENUM
        required: true 
      },
      name: { type: String, required: true }, // Display name like "Lunch Break", "Tea Break"
      startTime: { type: String, required: true }, // Format: "HH:MM" (24-hour)
      endTime: { type: String, required: true }, // Format: "HH:MM" (24-hour)
      isActive: { type: Boolean, default: true }
    }],
    
    // UI controls
    canCheckIn: { type: Boolean, default: true },
    canCheckOut: { type: Boolean, default: true },
    canTakeBreak: { type: Boolean, default: true },
    
    // Analytics access control
    canViewAnalytics: { type: Boolean, default: false },

    // Live attendance board (view-only, delegated access)
    canViewLiveAttendance: { type: Boolean, default: false },

    // Resource request management (delegated HR / staff access)
    canManageResourceRequests: { type: Boolean, default: false },

    // HR Query management (delegated HR / staff access)
    canManageHRQueries: { type: Boolean, default: false },

    // Bulk attendance actions on admin summary (live refresh, end breaks)
    canManageBulkAttendanceActions: { type: Boolean, default: false },

    // IT Support tier 1 — view tickets / Operational Dashboard (IT)
    canViewITSupport: { type: Boolean, default: false },

    // IT Support tier 2 — update status/priority/comments; implies view
    canManageITSupport: { type: Boolean, default: false },

    // IT Support tier 3 — assign tickets to IT staff; implies write + view
    canAssignITSupport: { type: Boolean, default: false },
    
    // Privilege levels: 'restricted', 'normal', 'advanced'
    privilegeLevel: { 
      type: String, 
      enum: ['restricted', 'normal', 'advanced'], 
      default: 'normal' 
    },
    
    // Additional restrictions for restricted users
    restrictedFeatures: {
      type: {
        canViewReports: { type: Boolean, default: false },
        canViewOtherLogs: { type: Boolean, default: false },
        canEditProfile: { type: Boolean, default: true },
        canRequestExtraBreak: { type: Boolean, default: true }
      },
      default: {}
    },
    
    // Advanced features for advanced users
    advancedFeatures: {
      type: {
        canBulkActions: { type: Boolean, default: false },
        canExportData: { type: Boolean, default: false }
      },
      default: {}
    },

    // Auto-break on inactivity settings
    autoBreakOnInactivity: { type: Boolean, default: false },
    inactivityThresholdMinutes: { type: Number, default: 5, min: 1, max: 60 },

    // When true, late arrival (beyond grace period) marks the day as half-day. When false, only "late" is recorded, not half-day.
    lateArrivalMarksHalfDay: { type: Boolean, default: false }
  },
  
  // --- DASHBOARD ACCESS CONTROL ---
  // Controls which dashboards users can access (HR Dashboard, IT Dashboard)
  // Admin always has access to both (hardcoded in middleware)
  dashboardAccess: {
    hr: { type: Boolean, default: false },
    it: { type: Boolean, default: false }
  },

  // --- RBAC (Phase 1) ---
  // `role` string remains the legacy display/compat mirror until cutover.
  // AuthorizationService prefers primaryRoleId when set.
  primaryRoleId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Role',
    default: null,
    index: true,
  },
  permissionOverrides: {
    type: [{
      key: { type: String, required: true },
      effect: { type: String, enum: ['allow', 'deny'], required: true },
      reason: { type: String, default: '' },
      updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      updatedAt: { type: Date, default: Date.now },
    }],
    default: [],
  },
  permissionVersion: { type: Number, default: 0 },
}, { timestamps: true });

// ── PERFORMANCE INDEXES ──────────────────────────────────────────────────────
// Covers the paginated employees query: { role: {$ne:'Admin'}, isActive: true }
// sorted by fullName. Without this, Mongo does a full collection scan on every
// page turn → 1.5 s latency. With the index, it becomes a fast index-range scan.
userSchema.index({ role: 1, isActive: 1, fullName: 1 }, { background: true });

// Covers server-side employee search by name / code / email
userSchema.index({ fullName: 1 }, { background: true });
userSchema.index({ employeeCode: 1 }, { background: true });
// ─────────────────────────────────────────────────────────────────────────────

module.exports = mongoose.model('User', userSchema);