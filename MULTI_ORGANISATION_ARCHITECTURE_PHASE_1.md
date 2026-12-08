# SchoolFlow Phase 1 — Multi-Organisation Architecture Design

**Status:** Design approved; implementation not yet applied  
**Target branch:** `fix/billing-persistence-fail-closed`  
**Target database:** `schoolflow-staging` (`jzrxzbejnudzkhbjyxai`)  
**Production / `main` / Vercel:** Out of scope; do not modify.

## 1. Product decision

A single authenticated person (`auth.users.id`) may belong to multiple independent school organisations and school groups. Each membership has its own role, campus scope, status and permissions. A group may operate multiple school campuses. A school remains the unit that owns operational school records.

The same person can therefore be, for example:
- a teacher at Independent School A;
- a finance officer at Group B's Campus 2; and
- an organisation administrator for Group C.

These memberships must not share privileges implicitly.

## 2. Current-state findings

The Staging schema currently has 23 public tables, 76 RLS policies and 19 tables with a `school_id` column. There are no organisation, campus or membership tables.

Important current constraints:
- `profiles.id` is the primary key and references `auth.users(id)`; each profile has one required `school_id` and one role.
- The profile role check currently allows only `admin`, `head_teacher` and `teacher`.
- The application loads one profile and reads `profile.school_id` throughout the portal.
- Server authentication resolves one profile/school.
- `schoolflow_my_school_id()` returns the single school on the profile.
- `schoolflow_current_user_subscription_access_allowed()` currently recognises staff through `profiles.school_id` and parents through `student_guardians`.
- Finance grants and school ownership history include composite constraints tying a user to one profile/school.
- `school_subscriptions` and `school_subscription_payments` are currently school-scoped.
- Existing parent links are school-scoped and must remain isolated.

The current Staging project has no school, profile, class or student rows. Schema review is possible, but a populated legacy-data migration cannot be validated using current Staging data alone.

## 3. Canonical data model

### 3.1 Global identity

Keep Supabase Auth as the identity source. Keep `profiles` as the one-per-user global profile (display name and global preferences). During the compatibility period, retain its existing `school_id` and `role` fields as legacy/default-context fields only; new authorization must not rely on them.

Do not create a second Auth user or duplicate profile to represent a second school membership.

### 3.2 Organisations

Add `public.organizations`:

- `id uuid primary key`
- `name text not null`
- `organization_type text not null` — `independent` or `group`
- `status text not null` — initially `active` or `suspended`
- `created_by uuid references auth.users(id)`
- `created_at`, `updated_at`

An independent school is represented by an organisation of type `independent` with one school. A school group is an organisation of type `group` with one or more schools.

### 3.3 Schools as campuses

Add nullable `schools.organization_id uuid references organizations(id)` first. Backfill every existing school to its own independent organisation, then validate and make the column NOT NULL in a later migration after backfill verification.

A school record remains a campus/operating school unit. Keep existing operational `school_id` foreign keys on students, classes, attendance, results, finance, guardians and other school-owned records. Do not duplicate `organization_id` across every operational table in Phase 1; resolve organisation through `schools.organization_id`.

### 3.4 Organisation memberships

Add `public.organization_memberships`:

- `id uuid primary key`
- `organization_id uuid not null references organizations(id)`
- `user_id uuid not null references auth.users(id)`
- `role_key text not null` (initial roles: `owner`, `organization_admin`, `billing_admin`, `viewer`)
- `campus_scope text not null` — `all` or `assigned`
- `status text not null` — `invited`, `active`, `suspended`
- `created_at`, `updated_at`
- unique active identity constraint on `(organization_id, user_id)` (enforce one current membership per person and organisation; role changes update the row or are separately audited).

An organisation membership with `campus_scope = 'all'` can operate across all campuses only for permissions granted by its organisation role. An `assigned` organisation membership does not itself grant operational access to every campus.

### 3.5 Campus memberships

Add `public.school_memberships`:

- `id uuid primary key`
- `school_id uuid not null references schools(id)`
- `user_id uuid not null references auth.users(id)`
- `role_key text not null` (initial roles: `school_admin`, `head_teacher`, `teacher`, `finance_officer`, `staff_viewer`)
- `status text not null` — `invited`, `active`, `suspended`
- `created_at`, `updated_at`
- unique current membership on `(school_id, user_id)`.

A campus membership is valid only when the user also has an active organisation membership for the organisation that owns that school. Enforce this relationship in trusted database functions/constraints and RLS, not only in the UI.

Parents remain linked through `student_guardians`; parent access is not converted into staff membership.

### 3.6 Permission model

Use role-to-permission mappings enforced by private database helpers. Keep the existing finance permission grants working during transition. Do not add a generic free-form permission system until the complete permission catalogue and deny/override precedence are specified.

If custom per-user grants are later required, attach them to a specific membership (not just `user_id`) so grants cannot leak across organisations or campuses.

## 4. Access resolution and RLS

Create private, caller-bound helpers, conceptually:

- `private.user_is_organization_member(organization_id)`
- `private.user_can_access_school(school_id)`
- `private.user_has_school_permission(school_id, permission_key)`
- `private.user_has_organization_permission(organization_id, permission_key)`

Every helper must derive the caller from `auth.uid()`; it must not trust a caller-supplied user ID. Use a fixed safe `search_path`, schema-qualified objects, minimal EXECUTE grants and no exposed helper that can probe arbitrary users or tenants.

For a school-scoped row, access is allowed only when:
1. the row's `school_id` resolves to a school in an organisation;
2. the caller has an active organisation membership;
3. the caller either has an active membership for that campus or an organisation membership with `campus_scope = 'all'`; and
4. the caller's role/permission allows the requested operation; and
5. subscription enforcement permits access, except for explicitly permitted renewal/account-recovery flows.

Keep parent access separate and constrained by the exact guardian-to-student relationship and school. Never let organisation membership alone expose another organisation's parent or student records.

Do not replace existing RLS policies in one broad operation. Inventory each table's existing SELECT/INSERT/UPDATE/DELETE policies and RPCs, then migrate table-by-table. Preserve restrictive subscription policies and rework their membership predicate before activating multi-campus access.

## 5. Authentication and application context

The login identity is global. After authentication, the application loads the user's active organisation memberships and campus memberships. The user selects an active organisation and, where relevant, an active campus.

The client may send the selected organisation/campus IDs as context, but the server and RLS must independently validate that the authenticated user is a member. A client-provided ID is never proof of access.

Update the server authentication helper to return:
- authenticated `userId`;
- global profile information;
- available organisation memberships;
- available campus memberships; and
- the validated active organisation/campus context for the request.

Do not silently choose the first membership when a user belongs to multiple organisations. Require an explicit active-context selection, persist it only as a convenience, and revalidate it on every request.

The portal must gradually replace direct `profile.school_id` assumptions with an explicit active workspace context. Keep a compatibility adapter until all screens and APIs are migrated.

## 6. Invitations and onboarding

A school invitation should create or activate a campus membership for an existing or newly authenticated user; it must not fail merely because that user already has a profile in another organisation.

Organisation invitations and campus invitations must be distinct and scope-bound. Acceptance must validate:
- verified invite email matches the authenticated account;
- invitation is unexpired, pending and not revoked;
- inviter had permission to invite into that exact scope;
- invited role is permitted for that inviter;
- campus belongs to the invited organisation.

Do not broaden existing invitation policies or role checks without tests.

## 7. Ownership and billing implications

- Existing `school_ownership_history` is campus/school-scoped and uses profile-plus-school foreign keys. It cannot simply become organisation ownership history. Add a separate organisation ownership/governance model or explicitly migrate it in a later, audited step.
- Keep existing school-level subscriptions operational during the identity transition. Do not silently change trial dates, payment records, plan amounts or lockout behaviour.
- Group-level subscription billing is a later phase. It will need an explicit entitlement model covering campus count, student count, plan features, payment allocation and renewal/lockout semantics.
- Billing helpers and all subscription RLS must be updated to understand memberships before multi-campus users are enabled.

## 8. Migration and rollout sequence

1. **Schema-only additive migration:** create organisations and membership tables, add nullable `schools.organization_id`, indexes, constraints and RLS; no destructive changes.
2. **Backfill migration:** create one independent organisation per existing school; set each school's organisation; create organisation and campus memberships from existing profiles/ownership records. Use deterministic, idempotent backfill logic and report unmapped/ambiguous users rather than guessing.
3. **Verification gate:** assert every school maps to exactly one organisation; every active campus membership has a matching organisation membership; every legacy staff profile has a valid campus membership; no duplicate current memberships; parent links remain unchanged.
4. **Membership-aware helper migration:** add private helper functions and grants without yet removing legacy access paths.
5. **Compatibility application changes:** active workspace selector, multi-membership authentication, invitations and API context.
6. **RLS cutover:** table-by-table policy/RPC migration with negative cross-tenant tests.
7. **Legacy retirement:** only after complete coverage, deprecate `profiles.school_id`, `profiles.role` and single-school helper assumptions.

Because Staging currently has no representative school data, seed synthetic test organisations, campuses, staff and parent/guardian relationships in a disposable test fixture before validating backfill and RLS. Do not use Production data as a shortcut.

## 9. Required acceptance tests

- One user can belong to two independent organisations with different roles.
- One user can belong to a school group and one or more independent schools.
- Group administrator with all-campus scope can access permitted records at every campus in that group.
- Campus principal cannot read or modify another campus's records unless explicitly granted.
- Teacher assigned to Campus A cannot access Campus B by changing request parameters.
- A user cannot access another organisation by guessing its UUID.
- A parent linked to a child in one school cannot see unrelated students or another organisation's records.
- Suspending one membership removes access to that scope without disabling the user's other valid memberships.
- Removing one campus membership does not remove other memberships.
- Subscription lockout and renewal remain correctly scoped.
- Invitations to an existing user add a membership without creating a duplicate Auth identity/profile.
- Finance permission grants and audit history remain scoped to the exact campus/membership.

## 10. Explicitly out of scope for Phase 1

- Production schema or data changes.
- Changes to `main`, merge, Vercel deployment or environment variables.
- Group billing activation or changes to live subscription pricing.
- Multi-campus academic calendar, timetabling, class/teacher assignment redesign.
- Removing legacy columns or policies before the application and RPCs have been migrated.
- Claiming enterprise readiness before cross-tenant tests pass.

## 11. Current recommendation

Proceed with an additive, compatibility-first foundation. Do not attempt a one-shot rewrite of profiles, authentication, billing and all RLS policies. The most important release gate is proven tenant isolation across multiple organisations and campuses.
