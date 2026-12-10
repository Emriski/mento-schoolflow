# SchoolFlow — Staging SQL Migration & Verification Runbook

> **Production Freeze Warning:** Never apply unverified migrations directly to Production (`rkwcfkkckfitcgvstekr`). Always push and validate against **Staging (`jzrxzbejnudzkhbjyxai`)** first, keeping all existing users, passwords, schools, and billing records intact.

## 1. Pending Additive Migrations (Apply in Exact Chronological Order)

All migrations below are strictly **additive and idempotent** (`CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`, `DROP POLICY IF EXISTS` + `CREATE POLICY`). No existing tables, columns, rows, or user accounts are dropped or modified destructively.

| Order | Migration File | Purpose |
|---|---|---|
| 1 | `supabase/migrations/20261209120000_schoolflow_role_messaging_and_meetings.sql` | Role-scoped messaging & live meetings |
| 2 | `supabase/migrations/20261209130000_parent_appointment_booking_rls.sql` | Parent appointment booking RLS |
| 3 | `supabase/migrations/20261209140000_school_announcements_ticker.sql` | School announcements ticker table & RLS |
| 4 | `supabase/migrations/20261209150000_school_branding_logo.sql` | School branding logo URL column |
| 5 | `supabase/migrations/20261209160000_class_management_edit_delete_dedupe.sql` | Class dedupe + Admin edit/delete policies |
| 6 | `supabase/migrations/20261209170000_meetings_and_announcements_rls_fallback.sql` | Meetings & announcements RLS policy alignment |
| 7 | `supabase/migrations/20261210120000_class_grade_weightings.sql` | Per-class Tests / Homework / Exams percentage weightings |
| 8 | `supabase/migrations/20261210130000_subjects_timetable_homework_upgrade.sql` | `school_subjects`, `class_subject_assignments`, `homework_submissions`, timetable `room`/`teacher_id` columns & RLS |
| 9 | `supabase/migrations/20261210140000_announcement_reads_scales_and_reversals.sql` | `announcement_reads`, `school_grading_scales`, payment reversal audit columns & atomic **Admin-only** `schoolflow_reverse_fee_payment(uuid, text)` RPC |

## 2. Applying to Staging via Supabase CLI

```bash
# 1. Verify you are linked to STAGING (jzrxzbejnudzkhbjyxai) — NEVER Production
supabase projects list
supabase link --project-ref jzrxzbejnudzkhbjyxai

# 2. Preview pending migrations without executing
supabase db push --dry-run

# 3. Push additive migrations to Staging
supabase db push
```

## 3. Post-Push Verification Queries (Run in Staging SQL Editor)

```sql
-- 1. Confirm all new tables exist with Row-Level Security enabled
SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN (
    'class_grade_weightings',
    'school_subjects',
    'class_subject_assignments',
    'homework_submissions',
    'announcement_reads',
    'school_grading_scales'
  )
ORDER BY tablename;

-- 2. Confirm atomic Admin-only reversal RPC is present and locked down
SELECT routine_name, security_type
FROM information_schema.routines
WHERE routine_schema = 'public'
  AND routine_name = 'schoolflow_reverse_fee_payment';

-- 3. Confirm payment reversal audit columns exist on school_fee_payments
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'school_fee_payments'
  AND column_name IN ('is_reversed', 'reversed_at', 'reversed_by', 'reversal_reason')
ORDER BY column_name;

-- 4. Confirm PostgREST schema cache picks up the new tables/RPC immediately
NOTIFY pgrst, 'reload schema';
```

## 4. Environment Variables (Optional Gemini AI Teaching Studio)

All core workflows operate at **$0 recurring cost** with no extra environment variables. To enable the optional, staff-only Gemini Lesson Plan / Quiz Generator and Student Insights tools on Staging:

- `FEATURE_AI_CHAT=true`
- `GEMINI_API_KEY=<your-gemini-api-key>`
- `GEMINI_FAST_MODEL=gemini-3.5-flash-lite` (now the built-in default)
