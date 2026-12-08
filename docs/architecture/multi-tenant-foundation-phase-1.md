# SchoolFlow Multi-Tenant Foundation — Phase 1 Architecture

**Status:** Design approved for implementation planning; not yet applied to database or application runtime  
**Repository:** `Emriski/mento-schoolflow`  
**Target branch:** `fix/billing-persistence-fail-closed`  
**Target database for eventual rollout:** Staging only (`schoolflow-staging`)  
**Explicit exclusions:** `main`, Production Supabase, Vercel deployment, billing-provider secrets, and production data.

## 1. Confirmed product requirements

1. One authenticated user account may belong to multiple independent school organisations and school groups.
2. A user's role and permissions are scoped to each organisation and, where needed, to an individual school/campus.
3. An independent school is represented as an organisation with one school unit.
4. A school group is represented as an organisation with multiple school units.
5. A user may hold different roles in different organisations and campuses.
6. Existing school-owned records remain isolated by their existing `school_id` boundary during the transition.
7. The existing application must be evolved in place; no rewrite or destructive migration.

## 2. Domain model

### Organisation

An organisation is the customer/account boundary for SchoolFlow.

Proposed table: `public.organizations`

- `id uuid primary key`
- `name text not null`
- `organization_type text not null`, constrained to `independent_school` or `school_group`
- `status text not null`, constrained to approved lifecycle states
- `created_at`, `updated_at`

An independent school organisation has exactly one school unit. A school-group organisation may have multiple school units. Enforce the independent-school cardinality through a transactional creation/management RPC or deferred consistency check; do not rely on client-side validation.

### School unit / campus

Keep the existing `public.schools` table as the school-unit record to avoid renaming or rebuilding all existing foreign keys.

Add nullable `organization_id uuid references public.organizations(id)` during migration. It becomes mandatory for all active school units after backfill and validation. A school unit is a campus for a group, or the single school for an independent organisation.

Do not introduce a second competing `campuses` table in Phase 1. Revisit a separate campus entity only if later requirements prove that one school needs multiple physical sites with shared academic/legal identity.

### User identity and memberships

Keep `public.profiles` as the user-level profile keyed by `auth.users.id`. It must not remain the authorization source for one fixed school and one fixed role after the transition.

Proposed tables:

**`public.organization_memberships`**
- `id uuid primary key`
- `organization_id uuid not null`
- `user_id uuid not null references auth.users(id)`
- `role_key text not null`
- `status text not null` (invited, active, suspended, revoked)
- `created_at`, `updated_at`
- Unique active identity constraint on (`organization_id`, `user_id`)

**`public.school_memberships`**
- `id uuid primary key`
- `school_id uuid not null references public.schools(id)`
- `user_id uuid not null references auth.users(id)`
- `role_key text not null`
- `status text not null`
- Optional `organization_membership_id uuid` to ensure the school membership is backed by an organisation membership
- `created_at`, `updated_at`
- Unique active identity constraint on (`school_id`, `user_id`)

Organisation roles grant group-wide authority only where explicitly intended. School roles grant authority only within that school. A user may have an organisation-level group administrator role and a narrower campus role, or distinct roles across separate organisations.

### Permissions

Phase 1 should establish a stable permission model, not encode every future product permission in ad hoc role strings.

- Define a canonical permission catalogue in application/database documentation.
- Resolve effective permissions from the user's active organisation membership and active school membership.
- Deny by default.
- Prevent a school-level role from implicitly becoming an organisation-wide role.
- Keep platform operator privileges separate from customer memberships.
- Do not trust `user_metadata` or client-supplied role claims for authorization.

A later migration may add explicit role-permission and membership-permission tables if custom roles are required. Phase 1 should avoid premature permission-builder complexity while making role resolution membership-based.

## 3. Tenant and active-workspace context

The client may request an active organisation and school context for navigation. That selection is a *request*, not proof of access.

Every server/API request and RLS policy must independently verify:
1. `auth.uid()` is authenticated.
2. The user has an active membership in the requested organisation.
3. The requested school belongs to that organisation.
4. The user has an active school membership or an explicit organisation-level permission that grants the requested operation.
5. The requested operation is permitted for the effective role/permission set.
6. Subscription access is valid for the correct billing scope.

Never authorize using a client-stored `school_id`, a URL parameter, `user_metadata`, or a stale JWT role claim alone.

## 4. Data ownership and migration compatibility

Existing operational tables already carry `school_id`. Retain that boundary in Phase 1 for students, classes, attendance, results, guardians, fee records, finance, messages and other school-owned data.

Do not bulk-replace all `school_id` columns with `organization_id`. Organisation reporting should aggregate across school units only after membership and scope checks.

Keep `profiles.school_id` and `profiles.role` temporarily as legacy compatibility fields while the application and server routes are migrated. They must cease to be authoritative for access decisions. Do not drop them until all consumers, RLS policies, RPCs, triggers, invitations and authentication flows have been migrated and verified.

Staging currently has no school/profile/student/class records, so the first migration can establish the schema without a live-data backfill there. Production must be separately assessed and must not be touched under this authorization.

## 5. Authentication and application changes

The current server authentication resolver reads one `profiles` row and returns one `schoolId` and `role`. This is incompatible with multi-organisation membership.

Replace that model in a later application step with:
- A verified user identity.
- A list of active organisation memberships.
- Available school memberships under each organisation.
- A validated active organisation/school context per request.
- Effective permissions resolved server-side.

The portal must provide an organisation/workspace switcher and a school/campus switcher where the user has more than one eligible context. Switching context must re-fetch scoped data; it must not merely change a client variable.

Parent access remains based on explicit guardian-to-student links, scoped by school. A parent account may link to children in more than one school or organisation without granting access to unrelated school records.

## 6. RLS and database security requirements

- Enable RLS on all new tables.
- Grant only the minimum table privileges required by the Data API.
- Use membership predicates for all reads and writes.
- Every UPDATE policy must include both `USING` and `WITH CHECK`.
- Keep membership management operations restricted to authorised organisation/school administrators.
- Prevent users from granting themselves memberships or escalating their own roles.
- Validate that each `schools.organization_id` and school-membership relationship is consistent.
- Keep privileged helper functions in the non-exposed `private` schema where possible.
- Any required SECURITY DEFINER helper must set a safe `search_path`, check `auth.uid()` internally, have narrowly scoped execution grants, and be reviewed with Supabase security checks.
- Do not add broad PUBLIC/anon execute grants.
- Subscription enforcement must be adapted to the selected billing scope without weakening existing fail-closed behaviour.

## 7. Billing implications (not implemented in Phase 1)

Current `school_subscriptions` and `school_subscription_payments` are keyed to an individual school. This is not sufficient for consolidated school-group billing.

Do not change billing tables or payment flows in this Phase 1 foundation migration. Preserve existing school-level subscription behaviour while the organisation ownership model is introduced. A separate, reviewed billing phase must decide how independent-school subscriptions map to organisations and how school-group subscriptions cover multiple campuses, including limits, entitlements, payment recovery and grace periods.

## 8. Proposed migration sequence

1. Create `organizations`, `organization_memberships` and `school_memberships` with constraints and indexes.
2. Add nullable `schools.organization_id`.
3. Create private membership/context helper functions with least-privilege grants.
4. Create RLS policies for the new tables and organisation-school relationships.
5. Add a controlled organisation/school bootstrap RPC that creates an organisation, its initial school unit and initial owner memberships atomically.
6. Add validation constraints/triggers after the backfill strategy is proven.
7. Update server authentication and portal context resolution in a separate application change.
8. Migrate existing profile-based RLS and RPC authorization only after compatibility tests exist.
9. Retire legacy profile role/school authorization only after all code paths are migrated.

Because Staging is currently empty, a Staging bootstrap smoke test can use synthetic test identities and data after the migration is reviewed. No real users or Production records should be copied.

## 9. Required verification before Phase 1 can be called complete

- Independent-school organisation can be created with exactly one school unit.
- School-group organisation can be created with multiple school units.
- One user can belong to two unrelated organisations with different roles.
- A group administrator can access permitted campuses but not another organisation.
- A campus principal cannot access sibling campuses unless explicitly granted.
- A teacher with memberships in two schools sees only the selected school's data.
- A parent linked to students in two schools can see only those linked students.
- Users cannot self-create memberships, change their role, or switch to an unassigned school.
- Cross-school foreign-key manipulation is rejected.
- Subscription lockout and renewal access remain fail-closed and correctly scoped.
- Existing single-school flows remain functional during the compatibility period.
- Supabase security/performance checks show no new critical findings.

## 10. Explicit rollout boundary

This document is an architecture design only. No database DDL, RLS changes, user data changes, application runtime changes, secrets, deployment, merge or Production operation are authorized by this document.

Implementation must remain on `fix/billing-persistence-fail-closed` and `schoolflow-staging`. Any Production, `main`, or Vercel operation requires separate explicit approval.


## 11. Phase 1 implementation update — 8 December 2026

The following additive changes have now been applied to the Staging database and committed to the authorised feature branch:

- Added `organizations`, `organization_memberships`, and `school_memberships`.
- Added `schools.organization_id`; existing school IDs and school-owned records are retained.
- Backfilled each existing school as its own independent-school organisation and copied existing staff/creator access into membership rows.
- Added RLS to organisation, membership, and active-workspace tables.
- Added caller-bound membership predicates and a membership listing RPC.
- Added independent-school onboarding that creates an organisation, school unit, owner membership, and school membership atomically.
- Added school-group onboarding and an organisation-admin-only add-campus RPC.
- Updated invite acceptance so an existing user profile can gain an additional school and organisation membership without overwriting the legacy profile.
- Added session-scoped active-school context and a secure workspace-switch RPC.
- Updated the legacy `schoolflow_my_school_id()` and `schoolflow_my_role()` helpers to resolve the selected, membership-validated school.
- Updated subscription access checks to recognise valid memberships while preserving the existing fail-closed subscription period check.
- Updated server authentication to resolve the active school/role and expose the caller's memberships.
- Added a staff-portal organisation/campus selector and independent-school vs school-group onboarding choice.

### Staging verification performed

- Confirmed RLS is enabled on all four new tables.
- Confirmed anonymous users cannot execute the new membership/onboarding/context RPCs.
- Transactional smoke tests verified school-group creation, adding a second campus, selecting the second campus, and role resolution.
- Transactional invite test verified one user can retain a legacy profile in one independent school and accept an invitation into a second organisation without overwriting that profile.
- Transactional isolation test verified a different authenticated user sees zero memberships and cannot enumerate the test organisation.
- Test records were rolled back; Staging remains without persistent school, profile, class, or student test data.
- No critical Supabase security findings were reported after the changes.

### Remaining rollout limitation

The staff-portal code and database context are now wired for workspace switching, but a full browser-based end-to-end test with real school users has not been run. Staging has no populated school dataset, and the GitHub repository did not report an automated workflow run for the latest branch commit. Existing Supabase warnings remain for intentionally callable SECURITY DEFINER RPCs and the pre-existing leaked-password-protection setting; these need a separate security review.

The current subscription tables remain school-scoped. Consolidated organisation billing is deliberately deferred to its own reviewed phase. Production, `main`, and Vercel have not been changed.


### Additional scope note

The workspace selector and active-school context are implemented in the staff portal. The separate parent portal still needs its own multi-school child/workspace selector and browser-level verification. Parent guardian links remain protected by their existing student-link RLS rules; this Phase 1 rollout does not claim that the parent-facing UI is multi-school complete.
