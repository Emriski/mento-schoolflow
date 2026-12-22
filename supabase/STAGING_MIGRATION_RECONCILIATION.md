# Staging migration reconciliation — 22 December 2026

## Current state

- Git branch: `fix/schoolflow-stabilization-2026-12-21`
- Current branch commit: `876582268ceba37adbf49748e4df0729b10caec7`
- Staging Supabase project: `schoolflow-staging` (`jzrxzbejnudzkhbjyxai`)
- Repository migration files: **89**
- Staging migration-history records: **75**
- Repository-only migration versions: **14**
- Staging-only migration-history records: **0**

All staging-only migration SQL has been restored from `supabase_migrations.schema_migrations.statements` into matching versioned files in this branch. There are no staging-only versions remaining. The remaining repository-only files have been checked against the live schema and are mapped below; they should not be blindly replayed.

## Repository migrations not recorded in staging history

- `20261201175151_schoolflow_atomic_fee_record_and_payment.sql`
- `20261209120000_schoolflow_role_messaging_and_meetings.sql`
- `20261209130000_parent_appointment_booking_rls.sql`
- `20261209140000_school_announcements_ticker.sql`
- `20261209150000_school_branding_logo.sql`
- `20261209160000_class_management_edit_delete_dedupe.sql`
- `20261209170000_meetings_and_announcements_rls_fallback.sql`
- `20261210120000_class_grade_weightings.sql`
- `20261210130000_subjects_timetable_homework_upgrade.sql`
- `20261210140000_announcement_reads_scales_and_reversals.sql`
- `20261210150000_multi_child_parent_guardians.sql`
- `20261211193000_harden_school_announcements_rls.sql`
- `20261211200000_reversible_class_archiving.sql`
- `20261216120000_extend_subscription_enforcement.sql`

## Staging migration records without a matching repository filename

- None. Every staging migration version now has a matching SQL file in this branch.

## Repository-only migration mapping

| Repository migration | Staging finding | Safe disposition |
|---|---|---|
| `20261201175151_schoolflow_atomic_fee_record_and_payment` | Its RPC was absent; a hardened version is now installed and tracked as `20261222074739_harden_atomic_fee_record_rpc`. | Treat the old file as superseded; do not apply it separately. |
| `20261209120000_schoolflow_role_messaging_and_meetings` | Conversation and meeting tables/RPCs are present in staging. | Existing functionality; no replay needed. |
| `20261209130000_parent_appointment_booking_rls` | Parent appointment wrapper exists, but current parent portal code does not call it; current meeting policies cover parent cancellation. | Dormant/partially superseded; do not replay unchanged. |
| `20261209140000_school_announcements_ticker` | Announcement table and policies are present in the recovered announcement/branding migration. | Superseded by staging migration `20261214114700`. |
| `20261209150000_school_branding_logo` | `schools.logo_data_url` exists; current app uses the column directly and does not call the old logo RPC. | Superseded by storage-backed branding implementation. |
| `20261209160000_class_management_edit_delete_dedupe` | Direct delete/dedupe RPCs are not active; hard delete is revoked. | Replaced by reversible class archiving. |
| `20261209170000_meetings_and_announcements_rls_fallback` | The helper logic is present in the current private, non-recursive access helpers. | Superseded by later private helper migrations. |
| `20261210120000_class_grade_weightings` | Grade-weighting table and policies exist. | Superseded by staging academic migration `20261214114105`. |
| `20261210130000_subjects_timetable_homework_upgrade` | Subject, timetable and homework objects exist; homework access hardening is separately tracked. | Superseded by staging academic and homework RLS migrations. |
| `20261210140000_announcement_reads_scales_and_reversals` | Announcement reads, grading scales and fee reversal functionality exist. | Already represented by later staging migrations. |
| `20261210150000_multi_child_parent_guardians` | Guardian linking and multiple-guardian schema/RPCs exist. | Superseded by staging academic/guardian migrations. |
| `20261211193000_harden_school_announcements_rls` | Announcement RLS helper and policies exist in the recovered hardening migration. | Superseded by staging migration `20261214114700`. |
| `20261211200000_reversible_class_archiving` | The archive RPC and columns were already live but untracked; a reconciled migration is now installed as `20261222075105_reconcile_reversible_class_archiving`. | Keep old file for history; use the reconciled version for new environments. |
| `20261216120000_extend_subscription_enforcement` | Subscription gates are already present as RESTRICTIVE policies on the inspected tables. | Do not replay without a per-table diff. |

## Verified notes

- The staging database currently has RLS enabled on all inspected public and private tables. The portal-required `schools.is_demo` column is now present, and the atomic `schoolflow_save_fee_record` RPC is restored with an empty search path, admin-only authorization, a subscription check, and safe conflict handling.
- The broad subscription-access policies inspected on staging are already marked **RESTRICTIVE**, not permissive. Do not rewrite them just to silence an earlier warning.
- The staging result-completeness, result-batch locking, score constraints, teacher alerts, subject-teacher result policies, teacher-detail restrictions, recursion-safe access helpers, and invite subscription guard are now represented by SQL files recovered from the staging migration ledger.
- The three attendance/guardian policy helper functions have now been moved to the private schema for policy use, and authenticated execute access to the public helper RPCs has been revoked. The matching migration is `20261222073904_move_rls_helpers_to_private_schema.sql`.
- The staging database's public SECURITY DEFINER functions are pinned to an empty search path. Eleven remaining authenticated SECURITY DEFINER warnings are for intentional public RPCs that still require authorization review; do not blanket-revoke them.
- Leaked-password protection remains disabled in Supabase Auth and requires a Dashboard setting change; no supported Auth-settings write action is available through the connected Supabase tools.
- The stabilisation branch has the staging Supabase URL and publishable key, plus `SCHOOLFLOW_READ_ONLY_PREVIEW=false`, scoped to Preview only. It does **not** have a verified staging `SUPABASE_SERVICE_ROLE_KEY`; server-side billing and public online-admissions endpoints therefore fail closed until that staging secret is added to this branch's Preview environment. Never reuse a production service-role key.

## Safe operating rule

**Do not run a blanket `supabase db push`, `db reset`, or manually mark all migrations applied while this mismatch remains.** Reconcile each version against live tables, columns, constraints, indexes, policies, triggers, functions, and grants. Preserve staging data. Production must remain untouched.

## Next reconciliation steps

1. Map each repository-only migration to any equivalent staging migration or verified schema effect.
2. Reconstruct and commit source SQL for the staging-only result and membership/security changes that are currently live.
3. Add tests that compare critical live schema expectations to the migration source.
4. Only then decide whether any unapplied migration should be applied to staging.
