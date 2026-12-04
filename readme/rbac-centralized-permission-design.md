# Centralized RBAC & Permission Architecture — Technical Design

**Status:** Design revision — not implemented  
**Document version:** 2.0 (revised for mandatory security corrections)  
**Scope:** Single-company HR & Attendance Management System  
**Out of scope:** `tenantId`, `organizationId`, multi-tenancy, tenant middleware, cross-company architecture  

**Evidence convention**

| Marker | Meaning |
|--------|---------|
| **VERIFIED** | Confirmed in current repository source |
| **PROPOSED** | Design decision for implementation — not present today |
| **UNRESOLVED** | Requires human product/security approval before coding |

---

## 1. Existing Architecture Assessment

### 1.1 What exists today (VERIFIED)

| Layer | Current implementation | Evidence |
|-------|------------------------|----------|
| AuthN | JWT access (~15m) + httpOnly refresh cookie; SSO JWKS → AMS JWT | `backend/routes/auth.js`, `frontend/src/context/AuthContext.jsx` |
| JWT claims | `{ userId, email, role, authMethod }` — no permissions | login/refresh payload in `auth.js` |
| Roles | String enum: `Admin`, `HR`, `Employee`, `Intern`, `Operations` | `backend/models/User.js:9` |
| Capabilities | Per-user `featurePermissions` + `privilegeLevel` | `User.js:210–295`, `routes/manage.js` |
| AuthZ (backend) | `requireAdminOrHr` + inline role checks + FP middlewares | `middleware/*` |
| AuthZ (frontend) | Sidebar `roles[]`, sparse `PermissionProtectedRoute`, Admin bypass | `Sidebar.jsx`, `App.jsx`, `PermissionProtectedRoute.jsx` |
| Audit | Filesystem `log.txt` via `auditLogger`; separate `logAction` for some attendance | `services/auditLogger.js` |
| Authz tests | **None** | Existing `__tests__` cover lifecycle/tea-break/refresh only |

### 1.2 Architecture type (VERIFIED)

Hybrid **simple string-role RBAC** + **per-user boolean flags**. Not a centralized permission engine.

### 1.3 Critical verified gaps

| ID | Finding | Severity | Evidence |
|----|---------|----------|----------|
| G-01 | HR can set `role: 'Admin'` on create/update | Critical | `employees.js` PUT `assignIfPresent('role')`; `EmployeeForm.jsx` roles include Admin |
| G-02 | Public-form admin generate/bulk/status: `requireAuth` only | Critical | `admin/publicFormAdmin.js` |
| G-03 | Policies GridFS upload/replace: auth only (delete checks Admin) | Critical | `policiesGridFS.js` |
| G-04 | Medical cert GET + static path unauthenticated | Critical | `server.js:205–221` |
| G-05 | Clock-in/out and break flags are UI-only | High | `attendance.js` / `breaks.js` vs `usePermissions.jsx` |
| G-06 | Most admin FE routes: auth-only deep links | High | `App.jsx` |
| G-07 | JWT role trusted; demotion lag | High | `requireAdminOrHr.js` DB fallback only if role missing |
| G-08 | Leave PUT can edit content + status; weak approval actor on PUT | High | `admin/leaves.js` `allowedUpdateFields` |
| G-09 | Admin\|HR bundling | Critical (least-privilege) | `requireAdminOrHr` everywhere |
| G-10 | No field-level employee update AuthZ | High | Single `isAdminOrHr` for all PUT fields |
| G-11 | No durable authz audit; no authz tests | High | — |

### 1.4 Must preserve (VERIFIED dependencies)

Authentication lifecycle, attendance/leave/probation calculations, notifications/sockets, crons, existing User/Leave/Attendance documents, additive API response shapes.

### 1.5 Explicit non-goals

No multi-tenant fields or abstractions.

---

## 2. Target RBAC Architecture (PROPOSED)

### 2.1 Core principle

> A **role** is a named collection of **permissions**.  
> Authorization evaluates explicit keys via `AuthorizationService`.  
> After cutover, **never** authorize with `user.role === 'Admin'|'HR'|…`.

### 2.2 Logical model

```
Permission Catalogue (code, versioned ADMIN_BASE / HIGH_RISK sets)
        │ assigned deliberately to
Role documents (DB: system + custom)
        │ one primary role per user in Release 1
User.primaryRoleId + permissionOverrides[] + permissionVersion
        │
AuthorizationService → effective Set<string>
        │
requirePermission / requireSelfOrPermission middleware
```

### 2.3 Release-1 role cardinality (PROPOSED — resolves §5 correction)

**R1 uses exactly one role per user (`primaryRoleId`).**

| Decision | Rationale |
|----------|-----------|
| Single primary role | Matches today’s single `User.role` string; simpler SSO/import/create sync; avoids ambiguous UX |
| Multi-role (`roleIds[]`) | Deferred; schema may reserve the field empty, but R1 AuthZ reads only `primaryRoleId` |
| Legacy `role` string | Kept as **display/compat mirror** synced from primary role slug; **not used for AuthZ after cutover** |

Primary-role behavior:

- Sidebar labels, notifications targeting, and any remaining display code may read synced `role` string **for display only**.
- Effective permissions = permissions of `primaryRoleId` ∪ allow overrides − deny overrides.
- “Is this user an administrator?” for lockout checks = primary role `slug === 'admin'` **or** possession of `roles.permissions.manage` (prefer permission check).

### 2.4 Resolution order (PROPOSED)

1. Load `primaryRoleId` → role.permissions.  
2. Apply allow overrides.  
3. Apply deny overrides (**deny wins**).  
4. Assert required permission.  
5. Apply resource scope (self vs others) and field allowlists in the handler.

### 2.5 What replaces what

| Today (VERIFIED) | Target (PROPOSED) |
|------------------|-------------------|
| `requireAdminOrHr` | `requirePermission(...)` / `requireAnyPermission([...])` |
| Admin FE/BE bypass | Explicit Admin base permission set |
| FP ACL flags (live, IT, HR query, bulk, analytics, leaves) | Permission keys |
| FP operational config (break windows, auto-break, late half-day) | Remain config — not RBAC |
| Sidebar `roles: ['Admin','HR']` | `anyOf: ['employee.view']` etc. |

---

## 3. Permission Catalogue (PROPOSED)

### 3.1 Conventions

- Key: `module.resource.action`  
- Catalogue lives in code: `backend/rbac/permissionCatalogue.js`  
- Each entry: `{ key, module, label, description, risk: 'normal'|'high'|'critical', implies?: [], adminDefault: boolean, reviewRequired: boolean }`  
- DB roles may only store keys present in the catalogue version they were saved against.

### 3.2 Admin permission safety (mandatory correction §1)

**Do not** grant “every future catalogue key” to Admin automatically.

| Mechanism | Rule |
|-----------|------|
| `ADMIN_BASE_PERMISSIONS` | Explicit frozen set for the seeded Admin system role; versioned (`ADMIN_PERMISSION_SET_VERSION`) |
| New catalogue keys | Default `adminDefault: false` |
| High-risk / critical keys | `reviewRequired: true` — must be added to Admin (or any role) only via deliberate PR + seed migration bumping `ADMIN_PERMISSION_SET_VERSION` |
| Seed behavior | Upsert Admin role permissions = intersection of previous Admin grants with catalogue, **plus** only keys marked `adminDefault: true` for the new version; never silent “grant all” |
| System roles | `isSystem: true`, `protectFromLockout` on Admin; cannot delete; cannot rename slug; permission edits require `roles.permissions.manage` and pass lockout checks |

**Last active Admin protection**

- Before removing Admin role from a user, demoting Admin permissions that include `roles.permissions.manage`, or deactivating an Admin user: count users who still have `roles.permissions.manage` via an active Admin (or equivalent) assignment.  
- If count would drop to 0 → reject with `LAST_ADMIN_PROTECTED`.  
- Break-glass: ops-only script `scripts/rbac-break-glass-admin.js` (env-gated), audited outside normal APIs.

### 3.3 High-risk / critical permission class (PROPOSED)

Always `reviewRequired: true` (non-exhaustive):

- `roles.permissions.manage`, `roles.create`, `roles.update`, `roles.delete`
- `employee.role.assign.admin`, `employee.delete`, `employee.password.reset`
- `employee.identity.update`, `leave.medical_cert.others.view`
- `leave.application.edit`, `attendance.summary.others.edit`, `attendance.log.delete`
- `settings.security.update`, `cif.export`, `audit.view`
- `users.permissions.override`

### 3.4 Employee field-level permissions (mandatory correction §3)

**VERIFIED** — `PUT /api/admin/employees/:id` currently accepts in one gate (`employees.js`):  
`employeeCode`, `fullName`, `email`, `role`, `domain`, `designation`, `department`, `joiningDate`, `shiftGroup`, `isActive`, `alternateSaturdayPolicy`, `employmentStatus`, `leaveBalances`, `internshipDurationMonths`, `probationDurationMonths`, `workingDays`, `password`, `personalDetails`, `identityDetails`, `reportingPerson`.

Also separate routes: `PATCH .../shift`, `PATCH .../saturday-policy`, `DELETE`, probation-settings, create `POST /`.

**PROPOSED** field groups → permissions (reject unauthorized fields with 403 even if present in body):

| Permission | Fields / actions |
|------------|------------------|
| `employee.view` | List/read directory (non-sensitive list fields) |
| `employee.create` | Create user (subject to role-assign rules for initial role) |
| `employee.profile.update` | `fullName`, `email`, `employeeCode`, `domain`, `designation`, `department`, `reportingPerson` |
| `employee.personal.update` | `personalDetails` |
| `employee.identity.update` | `identityDetails` (**high-risk** — IDs / KYC-adjacent) |
| `employee.employment.update` | `joiningDate`, `employmentStatus`, `workingDays`, internship/probation duration fields on form |
| `employee.leave_balances.update` | `leaveBalances` |
| `employee.shift.update` | `shiftGroup`, `alternateSaturdayPolicy` (+ dedicated PATCH routes) |
| `employee.activate` / `employee.deactivate` | `isActive` true/false |
| `employee.password.reset` | `password` → `passwordHash` |
| `employee.role.assign` | Assign non-Admin system/custom roles within delegation authority |
| `employee.role.assign.admin` | Assign Admin |
| `employee.delete` | Hard delete |
| `employee.probation.configure` | `POST .../probation-settings` |
| `employee.public_form.generate` | Public form admin APIs |

`employee.update` as a single key is **retired** from the design — too coarse.

### 3.5 Medical certificate permissions (mandatory correction §4)

| Key | Scope |
|-----|--------|
| `leave.medical_cert.own.upload` | Upload own cert (employee leave flow) |
| `leave.medical_cert.own.view` | Download own cert (owner of leave request) |
| `leave.medical_cert.others.view` | Download another employee’s cert |

**PROPOSED enforcement**

- Remove or disable unauthenticated `GET /medical-certificates/:fileId` and `express.static` for medical certs (`server.js:205–221` VERIFIED gap).  
- Serve only via authenticated API, e.g. `GET /api/leaves/medical-certificates/:fileId`, which:  
  1. Requires auth  
  2. Resolves LeaveRequest referencing that fileId  
  3. Allows if owner + `own.view` **or** `others.view`  
  4. Streams from GridFS — never public static  
- Upload already behind `authenticateToken` (VERIFIED); add permission + bind file metadata to uploader/leave.

### 3.6 Full catalogue keys by module (PROPOSED)

#### Attendance

`attendance.clock.in`, `attendance.clock.out`, `attendance.break.start`, `attendance.break.end`, `attendance.break.extra.request`, `attendance.early_checkout.request`, `attendance.summary.own.view`, `attendance.dashboard.self.view`, `attendance.log.note.own.update`, `attendance.summary.others.view`, `attendance.summary.others.edit`, `attendance.log.delete`, `attendance.override`, `attendance.bulk.manage`, `attendance.live.view`, `attendance.muster.view`, `attendance.admin.dashboard.view`, `attendance.early_checkout.decide`, `attendance.break.extra.decide`, `attendance.tea_break.admin.stop`, `attendance.recalculate`, `attendance.absent_to_leave`

#### Leaves

`leave.section.access`, `leave.own.view`, `leave.own.apply`, `leave.own.correct`, `leave.org.view`, `leave.create.on_behalf`, `leave.approve`, `leave.reject`, `leave.return`, `leave.application.edit`, `leave.delete`, `leave.allocate`, `leave.year_end.manage`, `leave.medical_cert.own.upload`, `leave.medical_cert.own.view`, `leave.medical_cert.others.view`, `leave.holidays.view`, `leave.accrual.manage`, `leave.years.manage`, `leave.autoconvert.manage`

#### Probation

`probation.view`, `probation.manage`, `probation.extend`, `probation.approve`, `probation.internship.manage`, `probation.settings.configure`, `probation.review.self`

#### Employees (see §3.4)

Plus `employee.org_options.view`

#### Settings / scheduling / policies / CIF

`settings.view`, `settings.notifications.emails`, `settings.year_end.manage`, `settings.security.update`, `settings.leaves_section.configure`, `settings.teams.configure`, `shifts.view`, `shifts.manage`, `locations.view`, `locations.manage`, `locations.geofence.check`, `holidays.manage`, `holidays.dataset.manage`, `policies.view`, `policies.manage`, `policies.feedback.admin`, `policy_templates.view`, `policy_templates.manage`, `cif.view`, `cif.manage`, `cif.export`, `cif.archive`

#### Delegated ops / self-service

`reports.view`, `analytics.view`, `analytics.export`, `analytics.cache.manage`, `resource_request.own.create`, `resource_request.own.view`, `resource_request.own.cancel`, `resource_request.manage`, `hr_query.own.create`, `hr_query.own.view`, `hr_query.manage`, `it_support.own.create`, `it_support.own.view`, `it_support.view`, `it_support.write`, `it_support.assign`, `ops_logs.view`, `announcements.view`, `announcements.create`, `announcements.manage`, `onboarding.self`, `onboarding.admin.manage`, `employee_docs.own`, `employee_docs.admin.manage`, `kyc.own`, `kyc.admin.manage`, `notifications.own.manage`, `notifications.activity.view`, `notifications.admin.clear`, `profile.view`, `profile.update`, `profile.avatar.manage`, `consent.self`, `metrics.view`

#### RBAC / audit / payroll placeholder

`roles.view`, `roles.create`, `roles.update`, `roles.delete`, `roles.permissions.manage`, `users.permissions.override`, `audit.view`, `payroll.placeholder.access` (only if payroll routes remain mounted)

#### Internal (service token — not user RBAC)

`internal.service` — authenticated via `X-Service-Token` only (VERIFIED); out of user permission UI.

---

## 4. Role–Permission Matrices (PROPOSED)

### 4.1 Admin system role

- Seeded from **versioned** `ADMIN_BASE_PERMISSIONS` (includes all `adminDefault: true` keys for that version).  
- Includes RBAC management, settings, policies, employee full field set, leave edit, attendance edit, CIF export mapping (replacing dead `super_admin`), audit view.  
- Adding a new critical key requires bumping `ADMIN_PERMISSION_SET_VERSION` and an explicit seed changelog — not automatic.

### 4.2 Employee / Intern / Operations (summary)

| Role | Core grants |
|------|-------------|
| Employee | Self attendance/breaks/summary; leave own + section; profile; notifications; announcements view/engage; own resource/HR/IT create; onboarding/consent/KYC/docs own; medical own upload/view |
| Intern | Same self-service as Employee (leave *types* still business-ruled) |
| Operations | Clock/break/own summary; **no** leave; optional IT/HR/ops via overrides or custom role — not in base template |

### 4.3 Custom roles

Created only with permissions ⊆ actor’s **delegatable set** (see §5).

---

## 5. Role Delegation Security (PROPOSED — mandatory correction §2)

### 5.1 Definitions

| Term | Meaning |
|------|---------|
| Effective permissions | Resolved set for a user |
| Delegatable permissions | Effective permissions **minus** keys marked `nonDelegatable: true` |
| Non-delegatable (default) | `roles.permissions.manage`, `roles.create`, `roles.delete`, `employee.role.assign.admin`, `users.permissions.override`, break-glass equivalent |

`roles.update` may edit roles **only** within delegatable subset. Granting `roles.permissions.manage` is Admin-base only.

### 5.2 Rules (enforce on every write path)

1. **Create/update role:** every permission in the payload must be ∈ actor.delegatablePermissions.  
2. **Assign role to user:** every permission of the target role must be ⊆ actor.delegatablePermissions **OR** actor has `employee.role.assign.admin` for Admin role only under stricter rule.  
3. **Cannot assign Admin** without `employee.role.assign.admin`.  
4. **Cannot grant self** a role that adds permissions the actor does not already hold (no self-escalation via create+assign).  
5. **Employee create / PUT role field / bulk manage / import / SSO provisioning** all call the same `RoleAssignmentService.assertAllowed(actor, targetRoleSlug)`.  
6. **SSO (VERIFIED `ssoService.mapSSORoleToAMS`):** on *new* user create, map claim → system role slug then assert against a **system actor policy** (service account rules): e.g. SSO may create Employee/Intern/HR but Admin only if `SSO_ALLOW_ADMIN_PROVISION=true` (default false) — **UNRESOLVED** product flag. Existing users: do not change role on login (VERIFIED behavior today).  
7. **Manage Section bulk FP updates** must not become a backdoor to elevate AuthZ once FP ACL flags migrate to permissions.

### 5.3 Role deletion / reassignment

| Action | Rule |
|--------|------|
| Delete custom role | Forbidden if any user has it as `primaryRoleId`; require reassignment first |
| Delete system role | Always forbidden |
| Reassign users | Batch API with per-user assign checks + audit |
| Demote last Admin | Blocked (`LAST_ADMIN_PROTECTED`) |

---

## 6. HR Permission Matrix (PROPOSED — mandatory corrections §9)

Reconciles earlier §4/Appendix B contradictions.

### 6.1 Mandatory HR (product requirements)

| Requirement | Permissions |
|-------------|-------------|
| Own attendance marking | `attendance.clock.in`, `attendance.clock.out` |
| Own breaks | `attendance.break.start`, `.end`, `.extra.request` |
| Own summary | `attendance.summary.own.view` |
| Others’ summary read-only | `attendance.summary.others.view` only |
| Live attendance | `attendance.live.view` |
| Probation + internship | `probation.view`, `.manage`, `.extend`, `.approve`, `.internship.manage` |
| Leaves view / approve / reject / return | `leave.org.view`, `.approve`, `.reject`, `.return` + `leave.section.access` + own leave self-service |
| Employee management (controlled) | `employee.view`, `.create`, `.profile.update`, `.personal.update`, `.employment.update`, `.activate`, `.deactivate`, `.shift.update`, `.role.assign` (non-Admin) |

### 6.2 Explicit HR denials (defaults)

- `leave.application.edit`, `leave.delete`, `leave.create.on_behalf`  
- `attendance.summary.others.edit`, `attendance.override`, `attendance.log.delete`, `attendance.bulk.manage`  
- `employee.delete`, `employee.role.assign.admin`, `employee.password.reset`, `employee.identity.update`, `employee.leave_balances.update`  
- `leave.medical_cert.others.view`  
- `roles.*`, `settings.security.*`, `settings.teams.*`, `settings.leaves_section.configure`  
- `policies.manage`, `shifts.manage`, `locations.manage`, `cif.*`, `analytics.*`, `reports.view`, `announcements.manage`  
- `probation.settings.configure` (optional — see below)

### 6.3 Optional HR delegated capabilities (not in default seed)

Enable only via custom role or Admin edit of HR template after review:

| Optional | Keys |
|----------|------|
| Admin presence dashboard widgets | `attendance.admin.dashboard.view` |
| Early checkout / extra break decisions | `attendance.early_checkout.decide`, `attendance.break.extra.decide` |
| Reports / analytics | `reports.view`, `analytics.view` |
| HR notification emails | `settings.notifications.emails` |
| View others’ medical certs | `leave.medical_cert.others.view` (**high-risk**) |
| Password reset | `employee.password.reset` |
| Leave balances edit | `employee.leave_balances.update` |
| Public form generate | `employee.public_form.generate` |
| Announcements create | `announcements.create` |
| HR query manage | `hr_query.manage` |
| Leave allocate / year-end | `leave.allocate`, `leave.year_end.manage` |
| Probation settings | `probation.settings.configure` |
| Muster | `attendance.muster.view` |

### 6.4 Dashboard UX for HR (PROPOSED)

- Prefer Employee dashboard when `attendance.clock.in` is granted (own marking).  
- Admin dashboard only if `attendance.admin.dashboard.view` (optional).  
- Live Board allowed with `attendance.live.view` (remove VERIFIED Admin/HR exclude in `requireLiveAttendanceAccess.js`).  
- Others’ summary UI hides mutate controls without `.edit`.

---

## 7. Database Schema Changes (PROPOSED)

### 7.1 `Role`

```
name, slug (unique), description, permissions[],
isSystem, isActive, protectFromLockout,
catalogueVersion,            // catalogue version when last saved
createdBy, updatedBy, timestamps
```

### 7.2 `User` additive fields

```
primaryRoleId: ObjectId ref Role,
permissionOverrides: [{ key, effect: allow|deny, reason, updatedBy, updatedAt }],
permissionVersion: Number,   // increment on role/override/role-permission changes affecting user
role: String                 // LEGACY MIRROR only after cutover — synced from primary role slug mapping
```

Do **not** add organization/tenant fields.

### 7.3 `AuthorizationAuditLog`

Immutable create-only; see §12.

### 7.4 Catalogue versioning metadata

`Setting` key `rbac.adminPermissionSetVersion` / `rbac.catalogueVersion` (global single-company settings — VERIFIED Setting model is global key/value).

---

## 8. AuthorizationService Design (PROPOSED)

### 8.1 API

`getEffectivePermissions(userId)`, `can`, `assert`, `assertSelfOr`, `assertAssignableRole`, `assertRolePayloadDelegatable`, `bumpPermissionVersion`, `invalidateUserPermissions`.

### 8.2 Cache & invalidation (mandatory correction §6)

| Concern | Design |
|---------|--------|
| Multi-process | **Do not** rely on in-process Map alone or Socket.IO for AuthZ. Use **shared cache** (existing Redis if deployed) **or** skip caching and read Mongo on every privileged check in R1 |
| Recommended R1 | Resolve from Mongo with short shared TTL cache keyed `rbac:perms:{userId}:{permissionVersion}`; on miss, load role+overrides |
| Invalidation | On any role/override/assignment change: `$inc permissionVersion` on affected users; `DEL` cache key; emit `permissions_updated` for **UX refresh only** |
| Socket.IO | UI hint only — never sole invalidation channel |
| DB failure | Fail **closed** for permission checks (503/403) — do not fall back to JWT role |
| JWT | After cutover, JWT `role` is display/compat; AuthZ ignores it |
| Max stale window | **≤ 60 seconds** with shared TTL; **0 seconds** if no cache (always DB). Document chosen mode in deploy config `RBAC_PERM_CACHE_TTL_MS` (default 30000) |

### 8.3 `/auth/me`

Return `permissions: string[]`, `permissionVersion`, `primaryRoleId`, `role` (mirror), legacy `featurePermissions` for operational config during coexistence.

---

## 9. Backend Middleware Architecture (PROPOSED)

| Middleware | Use |
|------------|-----|
| `requirePermission('key')` | Standard |
| `requireAnyPermission([...])` | |
| `requireSelfOrPermission(param, 'others.key')` | |
| `requireFieldPermissions(map)` | Employee PUT field groups |

Deprecate adapters for old middlewares during dual-run; remove after cutover.

---

## 10. Leave Workflow Security (PROPOSED — mandatory correction §7)

### 10.1 VERIFIED current behavior

- PUT allowlist: `employee`, `requestType`, `leaveType`, `leaveDates`, `alternateDate`, `reason`, `status`, `createdAt`, `dayTypeAllocations`  
- PATCH status body: `status` ∈ Approved|Rejected, `rejectionNotes`, `overrideReason`; sets `approvedBy`, `approvedAt`  
- Return: `notes` → returnedBy/At  
- No self-approval block found in PATCH handler

### 10.2 PROPOSED operation split

| Operation | Endpoint | Permission | Allowed fields |
|-----------|----------|------------|----------------|
| Approve | `PATCH .../status` status=Approved | `leave.approve` | `status`, `overrideReason` (if policy), `rejectionNotes` cleared |
| Reject | `PATCH .../status` status=Rejected | `leave.reject` | `status`, `rejectionNotes` |
| Return | `PATCH .../return-for-correction` | `leave.return` | `notes` |
| Content edit | `PUT .../:id` | `leave.application.edit` | `requestType`, `leaveType`, `leaveDates`, `alternateDate`, `reason`, `dayTypeAllocations` — **not** `status` |
| Allocate | allocate endpoints | `leave.allocate` | allocation fields only |
| Delete | `DELETE` | `leave.delete` | — |
| Create on behalf | `POST` | `leave.create.on_behalf` | create allowlist |

**Status changes via PUT are forbidden** after cutover (must use PATCH).

### 10.3 Self-approval

**Default PROPOSED:** reject if `request.employee` === actor (`LEAVE_SELF_APPROVAL_DENIED`), unless Setting `leave.allowSelfApproval === true` (**UNRESOLVED** business flag; default false).

### 10.4 Audit

Every approve/reject/return/content-edit writes AuthorizationAuditLog with actor, target leave id, before/after status (redacted), timestamps; keep `approvedBy`/`approvedAt` on LeaveRequest.

---

## 11. Complete API → Permission Mapping (mandatory correction §8)

Scope legend: `public` | `auth` (any logged-in) | `self` | `perm:<key>` | `service`

### 11.1 Intentionally public / special (VERIFIED)

| Method | Path | Design gate |
|--------|------|-------------|
| POST | `/api/auth/login` | public + geofence |
| GET | `/api/auth/callback`, POST `/sso-consume`, `/auto-login`, `/refresh`, `/logout`, `/validate-sso` | public / refresh rules |
| GET | `/api/sso/login`, `/api/auto-login/status` | public |
| * | `/api/public/*` | public + profile session |
| POST | `/api/policies/anonymous-feedback`, `/api/policies-gridfs/anonymous-feedback` | public |
| GET | `/health`, POST `/sso/logout` | public |
| GET | `/internal/*` | service token |
| GET | `/api/users/avatar/:id` | **UNRESOLVED** — today public; propose auth or signed URL |
| GET | `/api/policy-templates/hero-image/:fileId` | **UNRESOLVED** — today public |

### 11.2 Medical certificates (VERIFIED gap → PROPOSED)

| Method | Path | Proposed |
|--------|------|----------|
| GET | `/medical-certificates/:fileId` | **Remove/disable**; replace with authenticated API |
| USE | `/medical-certificates` static | **Remove** for private docs |
| POST | `/api/leaves/upload-medical-certificate` | `leave.medical_cert.own.upload` + ownership |
| GET | `/api/leaves/medical-certificates/:fileId` (new) | own.view or others.view + ownership check |

### 11.3 Attendance / breaks

| Method | Path | Permission / scope |
|--------|------|-------------------|
| GET | `/api/attendance/muster` | `attendance.muster.view` |
| GET | `/api/attendance/live-overview` | `attendance.live.view` |
| GET | `/api/attendance/status`, `/current-status`, `/my-weekly-log`, `/dashboard/employee`, `/early-checkout-request/mine` | auth + self |
| POST | `/api/attendance/clock-in` | `attendance.clock.in` |
| POST | `/api/attendance/clock-out` | `attendance.clock.out` |
| POST | `/api/attendance/early-checkout-request` | `attendance.early_checkout.request` |
| POST | `/api/attendance/auto-break`, PUT `/end-break` | `attendance.break.start` / `.end` (config still applies) |
| GET | `/api/attendance/actual-work-days`, `/summary` | self: `attendance.summary.own.view`; `?userId` other: `attendance.summary.others.view` |
| PATCH | `/api/attendance/log/:logId/note` | self note perm or others.edit |
| POST | `/api/breaks/start\|end\|request-extra` | break start/end/extra.request |

### 11.4 Leaves (employee)

| Method | Path | Permission |
|--------|------|------------|
| * | `/api/leaves/*` (except holidays) | `leave.section.access` + specific |
| GET | balances, types, my-requests, dashboard, year-end status | own view/apply suite |
| GET | `/holidays` | `leave.holidays.view` or auth |
| POST | request, eligibility, year-end-request | `leave.own.apply` |
| PUT | correct | `leave.own.correct` |
| POST | upload-medical-certificate | `leave.medical_cert.own.upload` |

### 11.5 Admin leaves

| Method | Path | Permission |
|--------|------|------------|
| GET | all, pending, employee/:id, analytics/counts | `leave.org.view` |
| POST | `/leaves` | `leave.create.on_behalf` |
| PUT | `/leaves/:id` | `leave.application.edit` only (no status) |
| PATCH | `/leaves/:id/status` | approve or reject by body |
| PATCH | return-for-correction | `leave.return` |
| PATCH | day-allocations; POST allocate; bulk-allocate | `leave.allocate` |
| DELETE | `/leaves/:id` | `leave.delete` |
| year-end * | | `leave.year_end.manage` |
| autoconvert/halfday jobs | | `leave.autoconvert.manage` |

### 11.6 Admin attendance / dashboard / requests

| Method | Path | Permission |
|--------|------|------------|
| GET | employee/:id, user/:id | `attendance.summary.others.view` |
| PATCH | toggle-status; PUT log; overrides; half-day; remove-override; bulk-override | `attendance.summary.others.edit` / `attendance.override` as appropriate |
| DELETE | log/:logId | `attendance.log.delete` |
| POST | absent-to-leave | `attendance.absent_to_leave` |
| POST | recalculate | `attendance.recalculate` |
| bulk-attendance-actions * | | `attendance.bulk.manage` |
| GET | dashboard-* | `attendance.admin.dashboard.view` |
| early-checkout / extra break decide | | decide permissions |

### 11.7 Employees

| Method | Path | Permission |
|--------|------|------------|
| GET | `/`, org-options | `employee.view` / `employee.org_options.view` |
| POST | `/` | `employee.create` + role assign rules |
| PUT | `/:id` | field-group permissions (§3.4) |
| PATCH | shift, saturday-policy | `employee.shift.update` |
| DELETE | `/:id` | `employee.delete` |
| probation-settings/status | | `employee.probation.configure` / `probation.view` |

### 11.8 Probation

| Path group | Permission |
|------------|------------|
| tracker, internships, summary, history, assignees | `probation.view` |
| settings GET/PUT | `probation.settings.configure` |
| confirm/unsuccessful/convert/complete | `probation.manage` / `probation.internship.manage` |
| extend | `probation.extend` |
| review decide | `probation.approve` or `probation.review.self` (assignee) |

### 11.9 Manage / settings / shifts / locations / holidays / datasets / leave-years / accrual

| Area | Permission |
|------|------------|
| `/api/admin/manage` (except migrate to Roles UI) | `roles.permissions.manage` or `users.permissions.override` for per-user overrides; remove unauthenticated `/test` or protect |
| settings hr/hiring emails | `settings.notifications.emails` |
| year-end-feature | `settings.year_end.manage` |
| enforce-logout, early-checkout flag, leaves-section, teams-* | `settings.security.update` / `settings.leaves_section.configure` / `settings.teams.configure` |
| shifts CRUD | `shifts.view` / `shifts.manage` |
| office locations | view/manage/geofence.check |
| holidays admin + bulk + dataset | `holidays.manage` / `holidays.dataset.manage` |
| leave-years * | `leave.years.manage` |
| leave-accrual * | `leave.accrual.manage` |

### 11.10 Reports / analytics / notifications / resource / IT / HR queries / logs

| Area | Permission |
|------|------------|
| reports POST * | `reports.view` |
| analytics GET * | `analytics.view` / export / cache.manage |
| notifications self | `notifications.own.manage` |
| activity-log / download / clear-all | `notifications.activity.view` / `notifications.admin.clear` |
| resource requests | own.* / manage |
| IT support | own / view / write / assign |
| HR queries | own / manage |
| logs hr/it/activity | `ops_logs.view` |

### 11.11 Announcements / tea-break

| Path | Permission |
|------|------------|
| list/mark-read/view/vote | `announcements.view` (+ auth) |
| create | `announcements.create` (polls/tea-break start require manage or create+flag) |
| pin/close/insights/receipts/admin delete | `announcements.manage` |
| tea-break active/end | auth self |
| tea-break stop | `attendance.tea_break.admin.stop` |

### 11.12 Policies / GridFS / templates / consent / onboarding / docs / KYC / public-form admin / CIF / payroll / metrics

| Area | Permission |
|------|------------|
| policies list/active/file | `policies.view` |
| upload/replace/delete/feedback admin | `policies.manage` / `policies.feedback.admin` |
| policy-templates writes | `policy_templates.manage` |
| consent * | `consent.self` |
| onboarding self | `onboarding.self` |
| onboarding admin * | `onboarding.admin.manage` |
| employee-documents mine/file ack | `employee_docs.own` (+ ownership) |
| employee-documents admin | `employee_docs.admin.manage` |
| kyc own / admin | `kyc.own` / `kyc.admin.manage` |
| public-form admin * | `employee.public_form.generate` |
| CIF CRUD/attachments | `cif.view` / `cif.manage` |
| CIF export/archive | `cif.export` / `cif.archive` (replace `super_admin`) |
| payroll * | `payroll.placeholder.access` or unmount |
| `/metrics`, `/cache-stats` | `metrics.view` |

**Catalogue completeness rule:** A release may not claim “catalogue complete” until every row in the verified route inventory (§ inventory from `server.js` + route files) appears in this mapping or in the public/special list. This section is the authoritative map for implementation checklists.

---

## 12. Audit Logging Design (PROPOSED — mandatory correction §10)

### 12.1 Storage

Mongo `AuthorizationAuditLog` — **create-only** via service; **no** update/delete HTTP APIs.

### 12.2 Events

Role CRUD; role permission changes; user role assign; overrides; employee sensitive field updates; leave approve/reject/return/content-edit; attendance override/delete; probation decisions; settings security changes; **authz failures** for high-risk keys (`AUTHZ_DENIED`) sampled or always for critical permissions.

### 12.3 Redaction

**Never** store in `before`/`after`:

- `password`, `passwordHash`, raw tokens, refresh cookies  
- Full medical certificate binary or URL query secrets  
- Full `identityDetails` values (store field names changed only, or last-4 masks)  
- Full KYC document contents  

Allowed: role slugs, permission key diffs, leave status transitions, employeeCode, resource ids, actor id/email, IP, userAgent, requestId.

### 12.4 Access

`audit.view` required to read; export optional same permission.

---

## 13. Frontend Authorization Architecture (PROPOSED)

### 13.1 `useAuthz()` / PermissionContext

Single source: `permissions[]` + `permissionVersion` from `/auth/me`. Methods: `can`, `canAny`. No Admin bypass.

### 13.2 Route guards

Every staff route declares required permissions. Deep links denied.

### 13.3 Sidebar / actions

Permission-based menu; hide edit/approve/delete without keys; employee form fields gated by field permissions; role dropdown filtered by assignable roles.

### 13.4 Roles management UI

Plain-language matrix; module grouping; lockout warnings; diff preview; system role badges.

### 13.5 Manage Section coexistence

Operational config (break windows, auto-break, late half-day) stays; ACL toggles migrate to Roles/Overrides.

---

## 14. Migration and Rollback (PROPOSED — mandatory correction §11)

### 14.1 Modes

| Mode | `RBAC_ENFORCE` | Behavior |
|------|----------------|----------|
| Off | `false` | Legacy AuthZ only (`requireAdminOrHr` / role strings / FP). New service may load but does not decide. |
| Shadow | `shadow` | Legacy decides response; AuthorizationService computes proposed decision; log mismatches to audit/metrics; **no user-facing change** |
| On | `true` | Permission service is sole AuthZ; legacy role strings ignored for AuthZ |

### 14.2 Compatibility

- Keep `User.role` synced from `primaryRoleId` slug map for display/SSO/notifications.  
- Keep `featurePermissions` for operational config; ACL flags ignored when enforce=true (permissions replace them).  
- Dual-write: changing primary role updates `role` string.

### 14.3 Migration steps

1. DB backup (mongodump) + restore drill.  
2. Seed roles + backfill `primaryRoleId` from `role`.  
3. Validate: every user has primaryRoleId; Admin count ≥ 1; permission sets match templates.  
4. Shadow mode ≥ N days; zero critical mismatches.  
5. Enforce=true per route group (leaves → employees → attendance → remainder).  
6. Remove legacy middleware.

### 14.4 Rollback

1. Set `RBAC_ENFORCE=false` (immediate).  
2. Redeploy previous middleware if needed.  
3. `role` string still valid.  
4. Role collection retained (harmless).  
5. Admin recovery: break-glass script if locked out during enforce=true.

### 14.5 Validation checklist

- Shadow mismatch rate  
- HR matrix integration tests green before HR route enforce  
- Last-Admin protection test  
- Medical cert unauthenticated access returns 401 after cutover  

---

## 15. Security Improvements Summary

Covers G-01…G-11: delegation rules, field-level employee AuthZ, medical cert lockdown, leave operation split + self-approval default deny, shared cache invalidation, durable redacted audit, complete endpoint mapping, no multi-tenant scope creep.

---

## 16. Automated Testing Strategy (PROPOSED — mandatory correction §12)

### 16.1 Actors

Admin, HR (mandatory template), Employee, Intern, Operations, CustomRole (subset), Attacker (Employee token).

### 16.2 Core cases

| Case | Expect |
|------|--------|
| HR others summary GET | 200 |
| HR attendance override/PUT log | 403 |
| HR leave approve/reject/return | 200 + audit |
| HR leave PUT content | 403 |
| HR self-approve own leave | 403 (default) |
| HR assign Admin | 403 |
| HR password reset / identity update | 403 default |
| HR medical others download | 403 default |
| Employee admin APIs | 403 |
| Operations leaves | 403 |
| Custom role cannot add `roles.permissions.manage` | 403 |
| Role delete with assigned users | 409 |
| Last Admin demotion | 403 |
| Medical GET unauthenticated | 401 |
| Public-form generate without perm | 403 |
| GridFS policy upload without perm | 403 |
| Clock-in without `attendance.clock.in` | 403 |
| Stale cache: bump permissionVersion → deny within TTL | pass |
| IDOR leave/doc/cert file of another user | 403 |
| Positive Admin paths | 200 for adminDefault perms |

### 16.3 Phase acceptance

| Phase | Criteria |
|-------|----------|
| P0 | G-02,G-03,G-04,G-01 assign lock tests green |
| P1 | Seed/backfill validation; shadow mode runnable |
| P2 | Full HR matrix tests green |
| P3 | Grep AuthZ `role ===` ≈ 0 in middleware paths; enforce=true |
| P4 | FE deep-link tests; Roles UI lockout test |
| P5 | Full matrix + regression suites green |

### 16.4 Regression

Login/SSO/refresh; leave balances; attendance recalculation; probation unit tests; notifications sockets (UX only).

---

## 17. Implementation Phases (PROPOSED)

| Phase | Scope |
|-------|-------|
| **0 Hotfix** | ✅ Implemented: public-form Admin\|HR gate; GridFS policy upload/replace Admin gate; medical cert auth+ownership API; block non-Admin assigning Admin; server-enforce clock/break featurePermissions. Unit tests under `backend/utils/__tests__/*`. |
| **1 Foundation** | ✅ Implemented: catalogue + versioned Admin base; Role + AuthorizationAuditLog models; User.primaryRoleId/overrides/permissionVersion; AuthorizationService; requirePermission middleware; requireAdminOrHr dual-run (false/shadow/true); seed script; `/auth/me` returns permissions[]; unit tests. Default `RBAC_ENFORCE=false`. |
| **2 HR cutover** | ✅ Implemented: leave approve/reject/return vs `leave.application.edit` (PUT no status); self-approve default deny; attendance others view vs edit/override/delete; employee field gates + create/delete; probation fine perms; `attendance.live.view` for HR; FE DashboardRouter + Live Board + leave/attendance edit UI gates. Unit tests: leaveWorkflowGuard, employeeFieldPermissions, catalogue. `requireFinePermission` always-on after seed. |
| **3 Full API** | ✅ Implemented (layered): §11 fine permissions added after coarse `isAdminOrHr`/`isAdmin` on settings, admin requests/dashboard/public-form, admin leaves leftovers, employees reads/shift, muster, reports, holidays/datasets/leave-years/accrual, onboarding/KYC/docs/policy-templates, announcements manage, tea-break stop, notifications admin, analytics, policies/GridFS, locations, shifts, payroll, CIF, manage overrides. Coarse gates retained until Phase 5 cleanup. Smoke test: `rbac/__tests__/phase3RouteGates.test.js`. |
| **4 FE + Roles UI** | ✅ Implemented: `useAuthz` + `FinePermissionRoute`; staff route/sidebar gates; `/api/roles` + **RolesPermissionsModal** from Manage Section (no separate page/sidebar entry); employee profile field gates; **typed intern roles** (Operations / Management / HR Intern) with separate permission bags in the modal. Full ACL toggle migration deferred to when `RBAC_ENFORCE=true`. |
| **5 Cleanup** | ✅ Partial: removed phantom `super_admin` CIF gates (export/archive = fine perms); closed CIF no longer editable via phantom role; Sidebar/MainLayout dropped unused `Manager` role; `roleAssignmentGuard` already excludes Manager. Remaining: drop coarse `requireAdminOrHr` after `RBAC_ENFORCE=true` soak; migrate Manage featurePermissions ACL into role bags / user overrides. |

---

## 18. Acceptance Criteria

1. AuthZ via AuthorizationService permissions only when `RBAC_ENFORCE=true`.  
2. Admin grants are versioned/explicit — not “all future keys”.  
3. Last Admin and system roles protected.  
4. Delegation rules block privilege escalation on roles, assign, create, bulk, SSO.  
5. Employee field groups enforced on PUT.  
6. Medical certs not publicly fetchable; own vs others permissions.  
7. R1 single `primaryRoleId`; legacy `role` not used for AuthZ after cutover.  
8. Shared invalidation; stale window ≤ configured TTL; fail closed.  
9. Leave approve/reject/return/edit separated; self-approve default deny; audit intact.  
10. Every protected endpoint mapped (§11).  
11. HR mandatory matrix satisfied; optional capabilities not auto-granted.  
12. Audit redaction + immutable logs + denied high-risk attempts logged.  
13. Shadow → enforce migration with backup/rollback/break-glass documented.  
14. Test matrix §16 green per phase.  
15. No multi-tenant artifacts introduced.

---

## 19. Unresolved Business Decisions (require human approval)

| ID | Question | Default if undecided |
|----|----------|----------------------|
| U-01 | Allow leave self-approval for Admin/HR? | **No** |
| U-02 | Should HR default include early-checkout/extra-break decide? | **No** (optional) |
| U-03 | Should HR default include admin dashboard widgets? | **No** (HR uses live + own clock + others summary) |
| U-04 | Should HR view others’ medical certificates? | **No** |
| U-05 | Should HR reset passwords? | **No** |
| U-06 | Should HR edit leave balances? | **No** |
| U-07 | Should HR generate public profile form links? | **Optional** — recommend Yes if HR owns onboarding |
| U-08 | SSO may auto-provision Admin from claim? | **No** (`SSO_ALLOW_ADMIN_PROVISION=false`) |
| U-09 | Keep public avatar + policy hero image unauthenticated? | Harden with auth or short-lived signed URLs |
| U-10 | R2 multi-role support needed in year 1? | **No** — single primary role |
| U-11 | Shared Redis required for R1 or DB-only AuthZ? | Prefer Redis if already in prod; else DB-only (TTL=0) |
| U-12 | Payroll placeholder routes: permission-gate or unmount? | Unmount or gate with `payroll.placeholder.access` Admin-only |
| U-13 | CIF export: map to Admin base or separate approval? | Include in Admin base as `cif.export` replacing dead `super_admin` |
| U-14 | Announcements: may any authenticated user post (VERIFIED today) or require `announcements.create`? | Require `announcements.create`; grant to Employee? **UNRESOLVED** (recommend grant Employee+HR+Admin for general posts; polls need manage) |

---

## Appendix A — Employee PUT field → permission (quick reference)

| Body field (VERIFIED) | Permission (PROPOSED) |
|-----------------------|------------------------|
| fullName, email, employeeCode, department, domain, designation, reportingPerson | `employee.profile.update` |
| personalDetails | `employee.personal.update` |
| identityDetails | `employee.identity.update` |
| joiningDate, employmentStatus, workingDays, internship/probation durations | `employee.employment.update` |
| leaveBalances | `employee.leave_balances.update` |
| shiftGroup, alternateSaturdayPolicy | `employee.shift.update` |
| isActive | `employee.activate` / `employee.deactivate` |
| password | `employee.password.reset` |
| role | `employee.role.assign` (+ `.admin` if Admin) |

---

## Appendix B — HR seed list (mandatory only — reconciled)

```
attendance.clock.in
attendance.clock.out
attendance.break.start
attendance.break.end
attendance.break.extra.request
attendance.summary.own.view
attendance.summary.others.view
attendance.live.view
leave.section.access
leave.own.view
leave.own.apply
leave.own.correct
leave.own (holidays via leave.holidays.view)
leave.holidays.view
leave.medical_cert.own.upload
leave.medical_cert.own.view
leave.org.view
leave.approve
leave.reject
leave.return
probation.view
probation.manage
probation.extend
probation.approve
probation.internship.manage
employee.view
employee.create
employee.profile.update
employee.personal.update
employee.employment.update
employee.activate
employee.deactivate
employee.shift.update
employee.role.assign
employee.org_options.view
profile.view
profile.update
notifications.own.manage
announcements.view
onboarding.self
consent.self
kyc.own
employee_docs.own
resource_request.own.create
resource_request.own.view
resource_request.own.cancel
hr_query.own.create
hr_query.own.view
it_support.own.create
it_support.own.view
```

Optional keys from §6.3 are **not** in the default HR seed.

---

## Appendix C — Implementation roadmap

1. Approve unresolved decisions U-01…U-14.  
2. Execute Phase 0 hotfixes.  
3. Phase 1 foundation + shadow.  
4. Phase 2 HR matrix.  
5. Phase 3 complete endpoint cutover using §11 as checklist.  
6. Phase 4 FE + Roles UI.  
7. Phase 5 cleanup + full test gate.

**Do not implement in this task.** This document is the revised blueprint for incremental, single-company RBAC delivery.
