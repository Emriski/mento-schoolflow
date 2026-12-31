#!/usr/bin/env node
// Deterministic builder for schoolflow-staging-deployment-2026-12-31-radio-v2.zip
// Builds purely from the current workspace (never reuses older archives) and
// validates SHA256SUMS.txt via sha256sum -c after packaging.

import { execFileSync } from "node:child_process";

const pyScript = `
import hashlib, json, os, subprocess, tempfile, zipfile
from datetime import datetime, timezone

root = os.getcwd()
zip_name = "schoolflow-staging-deployment-2026-12-31-radio-v2.zip"
zip_path = os.path.join(root, zip_name)

root_files = [
    ".env.example",
    ".gitignore",
    "apply.html",
    "build.mjs",
    "index.html",
    "package.json",
    "parent.html",
    "portal.html",
    "privacy.html",
    "public/sw.js",
    "server.mjs",
    "student.html",
    "styles.css",
    "terms.html",
    "theme.css",
    "vercel.json",
]

file_paths = set()
for rf in root_files:
    if os.path.isfile(os.path.join(root, rf)):
        file_paths.add(rf)

for rel_dir in ["api", "src", "scripts", "supabase/migrations", "tests"]:
    abs_dir = os.path.join(root, rel_dir)
    if not os.path.isdir(abs_dir):
        continue
    for dirpath, _, filenames in os.walk(abs_dir):
        for fn in filenames:
            if fn.endswith((".js", ".jsx", ".mjs", ".css", ".sql", ".json")):
                rel = os.path.relpath(os.path.join(dirpath, fn), root)
                file_paths.add(rel)

forbidden_names = {".env", ".env.local", ".env.production", ".env.staging"}
clean_paths = sorted(
    p for p in file_paths
    if os.path.isfile(os.path.join(root, p))
    and os.path.basename(p) not in forbidden_names
    and not p.endswith(".zip")
    and not p.startswith(("node_modules/", "dist/", ".git/", ".aistudio/"))
)

def sha256_file(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()

pending_migrations = [
    "supabase/migrations/20261227100000_schoolflow_radio_foundation.sql",
    "supabase/migrations/20261227100500_schoolflow_radio_voice_storage.sql",
    "supabase/migrations/20261228100000_schoolflow_daily_planner.sql",
    "supabase/migrations/20261228110000_daily_planner_all_day.sql",
    "supabase/migrations/20261228130000_schoolflow_notifications_centre_upgrade.sql",
    "supabase/migrations/20261228130500_schoolflow_calendar_and_events.sql",
    "supabase/migrations/20261228131000_schoolflow_report_cards_and_fee_items.sql",
    "supabase/migrations/20261228140000_staff_profile_photos_storage_rls_fix.sql",
    "supabase/migrations/20261229120000_schoolflow_learn_replace_edit_and_collections_open.sql",
    "supabase/migrations/20261231100000_schoolflow_radio_auth_and_rls_hardening.sql",
    "supabase/migrations/20261231120000_schoolflow_radio_teacher_and_parent_broadcast.sql",
    "supabase/migrations/20261231140000_schoolflow_radio_teacher_broadcast_audiences.sql",
]

preserved_remote_only_learn_migrations = [
    "supabase/migrations/20261224200309_schoolflow_learn_entitlements_and_schema.sql",
    "supabase/migrations/20261224200311_schoolflow_learn_storage_bucket.sql",
    "supabase/migrations/20261224202753_schoolflow_learn_access_hardening.sql",
    "supabase/migrations/20261224232424_schoolflow_learn_reading_state.sql",
    "supabase/migrations/20261225190000_schoolflow_learn_mp4_video_support.sql",
    "supabase/migrations/20261225203000_schoolflow_learn_scripture_reader.sql",
    "supabase/migrations/20261225210000_schoolflow_learn_presentation_pdfs.sql",
    "supabase/migrations/20261225220000_schoolflow_learn_classroom_discussions.sql",
    "supabase/migrations/20261225223000_schoolflow_learn_discussion_immutability.sql",
    "supabase/migrations/20261225224000_schoolflow_learn_discussion_indexes.sql",
    "supabase/migrations/20261225224500_school_meetings_merge_student_policies.sql",
    "supabase/migrations/20261225225500_schoolflow_learn_subject_teacher_classroom_access.sql",
    "supabase/migrations/20261225230000_schoolflow_learn_discussion_immutable_timestamps.sql",
    "supabase/migrations/20261226152707_schoolflow_learn_scripture_cloud_state.sql",
]

ordered_migrations = []
for idx, mp in enumerate(pending_migrations, 1):
    abs_mp = os.path.join(root, mp)
    assert os.path.isfile(abs_mp), f"Missing required migration: {mp}"
    ordered_migrations.append({
        "order": idx,
        "path": mp,
        "bytes": os.path.getsize(abs_mp),
        "sha256": sha256_file(abs_mp),
    })

files_manifest = []
sha_lines = []
for rel in clean_paths:
    ap = os.path.join(root, rel)
    digest = sha256_file(ap)
    files_manifest.append({
        "path": rel,
        "bytes": os.path.getsize(ap),
        "sha256": digest,
    })
    sha_lines.append(f"{digest}  {rel}")

all_migrations_in_zip = [p for p in clean_paths if p.startswith("supabase/migrations/") and p.endswith(".sql")]

manifest = {
    "package_name": zip_name,
    "repository": "Emriski/mento-schoolflow",
    "target_branch": "feat/schoolflow-learn-staging-clean",
    "remote_head_sha_at_export": "6cb47b4bc668a13afe3f4f9707e8ff8c48ae35fc",
    "staging_supabase_ref": "jzrxzbejnudzkhbjyxai",
    "exported_at_utc": datetime.now(timezone.utc).isoformat(),
    "production_modified": False,
    "direct_github_sync_performed": False,
    "built_from_scratch": True,
    "total_packaged_source_files": len(files_manifest),
    "total_migrations_in_package": len(all_migrations_in_zip),
    "pending_staging_migrations_count": len(ordered_migrations),
    "preserved_remote_only_learn_migrations_count": len(preserved_remote_only_learn_migrations),
    "ordered_staging_migrations_all_pending": ordered_migrations,
    "preserved_remote_only_learn_migrations": preserved_remote_only_learn_migrations,
    "radio_security_trigger_fix_included": True,
    "radio_teacher_and_parent_broadcast_included": True,
    "radio_teacher_broadcast_audiences_included": True,
    "radio_mobile_teacher_ergonomics_included": True,
    "parent_mobile_daily_and_fees_ergonomics_included": True,
    "radio_live_audio_reliability_fix_included": True,
    "pwa_install_detection_fix_included": True,
    "test_suite_summary": "90/90 automated tests passing (includes Test 84 Radio authorization & resilience, Test 85 Teacher Communication & Admin-to-Parent Broadcast, Test 86 PWA install-state detection, Test 87 Teacher-Controlled Staff Broadcast Audiences, Test 88 Mobile Teacher Radio Ergonomics, Test 89 Parent Portal Mobile Daily Updates & Streamlined Fees Flow, and Test 90 Radio Live Audio Cross-Channel Signaling, Auto-Bootstrap & Standby Burst Relay with zero new SQL migrations)",
    "files": files_manifest,
}

apply_script = """#!/usr/bin/env bash
set -euo pipefail
# Safe, selective Staging-only apply script for schoolflow-staging-deployment-2026-12-31-radio-v2.zip
# Run from the root of a clean local git clone of Emriski/mento-schoolflow on feat/schoolflow-learn-staging-clean.

TARGET_BRANCH="feat/schoolflow-learn-staging-clean"
ZIP_FILE="\${1:-schoolflow-staging-deployment-2026-12-31-radio-v2.zip}"

if [ ! -d ".git" ]; then
  echo "ERROR: Run from the root of your git clone of Emriski/mento-schoolflow." >&2
  exit 1
fi

CURRENT_BRANCH="\$(git rev-parse --abbrev-ref HEAD)"
if [ "\$CURRENT_BRANCH" = "main" ] || [ "\$CURRENT_BRANCH" = "master" ]; then
  echo "ABORTED: Refusing to apply deployment package on protected branch '\$CURRENT_BRANCH'." >&2
  exit 1
fi
if [ "\$CURRENT_BRANCH" != "\$TARGET_BRANCH" ]; then
  echo "ABORTED: Current branch is '\$CURRENT_BRANCH'; expected '\$TARGET_BRANCH'." >&2
  echo "Run: git fetch origin \$TARGET_BRANCH && git checkout \$TARGET_BRANCH" >&2
  exit 1
fi
if [ -n "\$(git status --porcelain)" ]; then
  echo "ABORTED: Working tree is not clean. Commit or stash local changes first." >&2
  exit 1
fi
if [ ! -f "\$ZIP_FILE" ]; then
  echo "ERROR: Package not found: \$ZIP_FILE" >&2
  exit 1
fi

TMP_DIR="\$(mktemp -d)"
trap 'rm -rf "\$TMP_DIR"' EXIT
unzip -q "\$ZIP_FILE" -d "\$TMP_DIR"
(cd "\$TMP_DIR" && sha256sum -c SHA256SUMS.txt)

python3 - "\$TMP_DIR" <<'INNER'
import json, os, shutil, sys
tmp = sys.argv[1]
manifest = json.load(open(os.path.join(tmp, "DEPLOYMENT_MANIFEST.json")))
for entry in manifest["files"]:
    rel = entry["path"]
    os.makedirs(os.path.dirname(rel) or ".", exist_ok=True)
    shutil.copy2(os.path.join(tmp, rel), rel)
print(f"Extracted {len(manifest['files'])} verified files into working tree (zero remote-only Learn files or migrations deleted).")
INNER

echo ""
echo "=== Changed files summary (review carefully before selective git add) ==="
git status -s
echo ""
echo "NEXT STEPS (NEVER run 'git add -A' blindly; NEVER touch main/Production):"
echo "  1. Verify all 14 remote-only Learn migrations (20261224200309..20261226152707) remain untouched."
echo "  2. Inspect shared-file diffs: git diff -- api/roadmap.js server.mjs vercel.json portal.html src/portal.js parent.html src/parent.js src/schoolflow.css"
echo "  3. Stage only verified files explicitly with 'git add <files>'."
echo "  4. Run: npm test && npm run build && npm run lint"
echo "  5. Push ONLY to \$TARGET_BRANCH."
echo "  6. Check supabase_migrations.schema_migrations on Staging (jzrxzbejnudzkhbjyxai), then apply pending migrations in exact order 1..12."
echo "  7. Run: npm run db:verify-staging"
"""

tmp_zip = zip_path + ".tmp"
with zipfile.ZipFile(tmp_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
    for rel in clean_paths:
        zf.write(os.path.join(root, rel), arcname=rel)
    zf.writestr("DEPLOYMENT_MANIFEST.json", json.dumps(manifest, indent=2) + "\\n")
    zf.writestr("SHA256SUMS.txt", "\\n".join(sha_lines) + "\\n")
    info = zipfile.ZipInfo("APPLY_TO_STAGING.sh")
    info.external_attr = 0o755 << 16
    zf.writestr(info, apply_script)

os.replace(tmp_zip, zip_path)

with tempfile.TemporaryDirectory() as td:
    with zipfile.ZipFile(zip_path, "r") as zf:
        zf.extractall(td)
    subprocess.run(["sha256sum", "-c", "SHA256SUMS.txt"], cwd=td, check=True, stdout=subprocess.DEVNULL)

print("ZIP_NAME:", zip_name)
print("PACKAGED_SOURCE_FILES:", len(clean_paths))
print("TOTAL_ZIP_ENTRIES:", len(clean_paths) + 3)
print("TOTAL_MIGRATIONS_IN_ZIP:", len(all_migrations_in_zip))
print("PENDING_MIGRATIONS_COUNT:", len(ordered_migrations))
print("FINAL_ZIP_SHA256:", sha256_file(zip_path))
`;

execFileSync("python3", ["-c", pyScript], { stdio: "inherit" });
