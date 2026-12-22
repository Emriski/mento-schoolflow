# Staging migration reconciliation — 22 December 2026

## Current state

- Git branch: `fix/schoolflow-stabilization-2026-12-21`
- Staging Supabase project: `schoolflow-staging` (`jzrxzbejnudzkhbjyxai`)
- Repository migration files: **61**
- Staging migration-history records: **69**
- Repository-only migration versions: **16**
- Staging-only migration-history records: **24**

This is a migration-history divergence, not proof that every listed migration is missing from the live schema. Some staging-only records may contain equivalent or consolidated changes from repository migrations with different versions/names. The live schema must be checked before any migration is marked applied or rerun.

## Repository migrations not recorded in staging history

- `20261201175151_schoolflow_atomic_fee_record_and_payment.sql`
- `20261205214336_identify_demo_schools.sql`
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
- `20261222080000_move_rls_helpers_to_private_schema.sql`

## Staging migration records without a matching repository filename

- `20261113200833` — `schoolflow_schema_baseline`
- `20261113201407` — `schoolflow_rls_initplan_optimization`
- `20261113201630` — `schoolflow_function_grants`
- `20261208183634` — `restrict_fee_proof_review_rpc_to_authenticated`
- `20261214114105` — `schoolflow_academic_subjects_homework_and_sibling_links`
- `20261214114700` — `schoolflow_announcements_branding_storage_hardening`
- `20261221171320` — `restrict_homework_submission_reads_to_guardians_and_staff`
- `20261221171809` — `restrict_learning_resource_reads_by_school_role_and_class`
- `20261221210128` — `schoolflow_staff_population_rpc`
- `20261221212829` — `student_activation_legacy_admin_compatibility`
- `20261221212935` — `student_school_membership_switching`
- `20261221212951` — `school_membership_list_security`
- `20261221213041` — `student_class_visibility`
- `20261221213116` — `student_activation_account_recovery`
- `20261222072249` — `strict_class_result_completeness`
- `20261222072413` — `lock_generated_class_results`
- `20261222072610` — `require_explicit_result_scores`
- `20261222072710` — `result_batches_use_active_workspace`
- `20261222072919` — `result_completion_teacher_alerts`
- `20261222072925` — `fix_result_completion_alert_assignment_join`
- `20261222073100` — `subject_teacher_results_access_and_leadership_generation`
- `20261222073134` — `restrict_teacher_result_completeness_details`
- `20261222073904` — `move_rls_helpers_to_private_schema`
- `20261222073917` — `restrict_result_entry_to_assigned_subject_teachers`

## Verified notes

- The staging database currently has RLS enabled on all inspected public and private tables.
- The broad subscription-access policies inspected on staging are already marked **RESTRICTIVE**, not permissive. Do not rewrite them just to silence an earlier warning.
- The staging result-completeness, result-batch locking, score constraints, teacher alerts, subject-teacher result policies, and teacher-detail restrictions exist in the live schema. The result migrations are not all represented by source files on this branch; their exact original SQL has not yet been reconstructed.
- The three attendance/guardian policy helper functions have now been moved to the private schema for policy use, and authenticated execute access to the public helper RPCs has been revoked. The matching migration is `20261222080000_move_rls_helpers_to_private_schema.sql`.
- The staging database's public SECURITY DEFINER functions are pinned to an empty search path. Eleven remaining authenticated SECURITY DEFINER warnings are for intentional public RPCs that still require authorization review; do not blanket-revoke them.
- Leaked-password protection remains disabled in Supabase Auth and requires a Dashboard setting change; no supported Auth-settings write action is available through the connected Supabase tools.

## Safe operating rule

**Do not run a blanket `supabase db push`, `db reset`, or manually mark all migrations applied while this mismatch remains.** Reconcile each version against live tables, columns, constraints, indexes, policies, triggers, functions, and grants. Preserve staging data. Production must remain untouched.

## Next reconciliation steps

1. Map each repository-only migration to any equivalent staging migration or verified schema effect.
2. Reconstruct and commit source SQL for the staging-only result and membership/security changes that are currently live.
3. Add tests that compare critical live schema expectations to the migration source.
4. Only then decide whether any unapplied migration should be applied to staging.
