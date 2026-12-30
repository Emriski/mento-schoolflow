#!/usr/bin/env node
// Read-only Staging Supabase schema verifier for SchoolFlow.
// Checks whether all 20261209*–20261210* additive tables & columns exist in Staging
// without modifying any data or requiring secret admin credentials.

const STAGING_URL = (
  process.env.SUPABASE_URL ||
  process.env.VITE_SUPABASE_URL ||
  "https://jzrxzbejnudzkhbjyxai.supabase.co"
)
  .trim()
  .replace(/\/+$/, "");

const STAGING_KEY = (
  process.env.SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  "sb_publishable_nzT3M1YesKsa451fkW3Q5g_F5TPW19o"
).trim();

const CHECKS = [
  { label: "school_meetings", path: "/rest/v1/school_meetings?select=id&limit=0", migration: "20261209120000" },
  { label: "school_announcements", path: "/rest/v1/school_announcements?select=id&limit=0", migration: "20261209140000" },
  { label: "schools.logo_data_url", path: "/rest/v1/schools?select=id,logo_data_url&limit=0", migration: "20261209150000" },
  { label: "class_grade_weightings", path: "/rest/v1/class_grade_weightings?select=id&limit=0", migration: "20261210120000" },
  { label: "school_subjects", path: "/rest/v1/school_subjects?select=id&limit=0", migration: "20261210130000" },
  { label: "class_subject_assignments", path: "/rest/v1/class_subject_assignments?select=id&limit=0", migration: "20261210130000" },
  { label: "class_timetables.room", path: "/rest/v1/class_timetables?select=id,room,teacher_id&limit=0", migration: "20261210130000" },
  { label: "homework_submissions", path: "/rest/v1/homework_submissions?select=id&limit=0", migration: "20261210130000" },
  { label: "announcement_reads", path: "/rest/v1/announcement_reads?select=id&limit=0", migration: "20261210140000" },
  { label: "school_grading_scales", path: "/rest/v1/school_grading_scales?select=id&limit=0", migration: "20261210140000" },
  { label: "school_fee_payments.is_reversed", path: "/rest/v1/school_fee_payments?select=id,is_reversed&limit=0", migration: "20261210140000" },
  { label: "students.photo_url", path: "/rest/v1/students?select=id,photo_url&limit=0", migration: "20261210150000" },
  { label: "school_radio_settings", path: "/rest/v1/school_radio_settings?select=school_id,voice_retention_days&limit=0", migration: "20261227100000" },
  { label: "radio_channels", path: "/rest/v1/radio_channels?select=id,channel_type&limit=0", migration: "20261227100000" },
  { label: "radio_channel_members", path: "/rest/v1/radio_channel_members?select=id,channel_id&limit=0", migration: "20261227100000" },
  { label: "radio_channel_locks", path: "/rest/v1/radio_channel_locks?select=channel_id,floor_epoch&limit=0", migration: "20261227100000" },
  { label: "staff_radio_presence", path: "/rest/v1/staff_radio_presence?select=school_id,availability&limit=0", migration: "20261227100000" },
  { label: "radio_voice_messages", path: "/rest/v1/radio_voice_messages?select=id,storage_path&limit=0", migration: "20261227100500" },
  { label: "daily_planner_blocks", path: "/rest/v1/daily_planner_blocks?select=id,is_all_day&limit=0", migration: "20261228100000/110000" },
  { label: "school_notification_preferences", path: "/rest/v1/school_notification_preferences?select=school_id,user_id,in_app_alerts&limit=0", migration: "20261228130000" },
  { label: "school_notifications.category", path: "/rest/v1/school_notifications?select=id,category,priority,action_tab&limit=0", migration: "20261228130000" },
  { label: "school_calendar_events", path: "/rest/v1/school_calendar_events?select=id,event_type,audience&limit=0", migration: "20261228130500" },
  { label: "student_report_cards", path: "/rest/v1/student_report_cards?select=id,is_published,next_term_begins&limit=0", migration: "20261228131000" },
  { label: "school_fee_structures", path: "/rest/v1/school_fee_structures?select=id,notes,is_active,fee_items&limit=0", migration: "20261228131000" },
  { label: "school_fee_records.fee_items", path: "/rest/v1/school_fee_records?select=id,payment_status,due_date,fee_items&limit=0", migration: "20261228131000" },
  { label: "schools.bank_account_number", path: "/rest/v1/schools?select=id,bank_name,bank_account_name,bank_account_number,payment_instructions&limit=0", migration: "20261228131000" },
  { label: "staff_profile_photos", path: "/rest/v1/staff_profile_photos?select=user_id,school_id,object_path&limit=0", migration: "20261228140000" },
  { label: "school_learn_entitlements", path: "/rest/v1/school_learn_entitlements?select=school_id,status,allow_parent_access&limit=0", migration: "20261224130000" },
  { label: "learn_collections", path: "/rest/v1/learn_collections?select=id,slug,is_coming_soon&limit=0", migration: "20261224130000" },
  { label: "learn_resources", path: "/rest/v1/learn_resources?select=id,storage_path,approval_status&limit=0", migration: "20261224130000" },
  { label: "learn_upload_intents.intent_kind", path: "/rest/v1/learn_upload_intents?select=id,intent_kind,target_resource_id&limit=0", migration: "20261229120000" },
];

async function run() {
  const headers = { apikey: STAGING_KEY, Accept: "application/json" };
  let ready = 0;
  let pending = 0;

  console.log(`Checking SchoolFlow schema against ${STAGING_URL} ...\n`);
  for (const check of CHECKS) {
    try {
      const res = await fetch(`${STAGING_URL}${check.path}`, { headers });
      const text = await res.text();
      const missingTable =
        res.status === 404 ||
        text.includes("PGRST205") ||
        text.includes("Could not find the table");
      const missingColumn =
        res.status === 400 &&
        (text.includes("42703") || text.includes("does not exist") || text.includes("Could not find the"));

      if (missingTable || missingColumn) {
        pending += 1;
        console.log(`  [PENDING] ${check.label.padEnd(34)} (migration ${check.migration})`);
      } else {
        ready += 1;
        console.log(`  [READY]   ${check.label.padEnd(34)} (HTTP ${res.status})`);
      }
    } catch (err) {
      pending += 1;
      console.log(`  [ERROR]   ${check.label.padEnd(34)} (${err?.message || err})`);
    }
  }

  console.log(`\nSummary: ${ready}/${CHECKS.length} ready, ${pending} pending.`);
  if (pending > 0) {
    console.log(
      "Run supabase/reconciliation/staging_apply_20261209_20261210.sql in the Staging Supabase SQL Editor (or run `supabase db push`), then re-run `npm run db:verify-staging`."
    );
  }
}

run();
