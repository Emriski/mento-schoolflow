# SchoolFlow Learn — Completion Plan

**Target:** Staging only  
**Working branch:** `feat/schoolflow-learn-staging-clean`  
**Related pull request:** #38 (draft; do not merge or deploy to Production as part of this work)  
**Staging Supabase project:** `jzrxzbejnudzkhbjyxai`

## Guardrails

- Do not change Production, Standard SchoolFlow billing, or the working Winner Education production setup.
- Preserve tenant isolation, authenticated access, school Learn entitlement checks, teacher class assignment restrictions, moderation, parent visibility controls, and private Storage.
- Do not create sample schools, students, fees, or fabricated learning resources in Staging.
- No paid video host, paid API, or third-party service is introduced without explicit approval.
- Staging is on Supabase Free. The current Learn bucket is private, permits only `application/pdf`, and has a 25 MiB per-file limit. Keep the initial Learn upload cap at 25 MiB; do not raise the global or bucket limit based on assumptions. Supabase Free's documented global maximum is 50 MB, but the bucket's current 25 MiB cap is the tighter existing application limit.
- Any media upload must use the existing server-issued upload intent, atomic quota reservation, private storage, post-upload verification, moderation, short-lived signed read URL, and tenant-scoped authorization pattern. Never expose a public bucket or permanent object URL.
- A feature is not complete merely because its database type, collection card, or placeholder exists. It must be wired into the actual portal and tested.

## Feature status from the repository audit

| Capability | Current state | Completion requirement |
|---|---|---|
| E-books and textbooks | Implemented for PDF | Preserve PDF reader, bookmarks, progress, class targeting, and moderation |
| Past questions | Implemented for PDF | Preserve paper, marking scheme, solution links, filters, and approval |
| Teacher resource upload | Implemented for PDF only | Add validated format-specific upload flows |
| Practical video lessons | MP4 upload and playback implemented; CI passed | Complete authenticated role/class acceptance tests |
| Bible and Quran library | Placeholder / future release | Structured reader, licensed/public-domain text sources, search, and navigation |
| Presentations | PDF presentation collection and role implemented | Native PPT/PPTX remains deferred until a safe conversion pipeline is available |
| Class discussion | Implemented with class-scoped threads, replies, realtime updates, and teacher moderation | Complete authenticated cross-class/tenant acceptance tests |
| Classroom whiteboard | Existing whiteboard/chat are integrated in live meetings; Learn Classroom hub now exposes them | Complete authenticated student join and whiteboard acceptance tests |
| Parent Learn access | Gated by school setting | Preserve opt-in, read-only, linked-child/class scope |
| Student/Learn login | Separate routes appear to use different credentials | Reconcile the student admission-number portal and Learn sign-in without breaking either |

## Phase 1 implementation status — 2026-12-25

- Added MP4-only upload support for the Practical Lessons & Videos collection; other collections remain PDF-only.
- Added client and server MP4 container-signature checks, MIME/extension checks, 25 MiB maximum size, and sanitized MP4 filenames.
- Added the video_file resource type and video/mp4 database constraints.
- Applied migration 20261225190000_schoolflow_learn_mp4_video_support to Staging. The private bucket now allows application/pdf and video/mp4, remains private, and retains its 25 MiB limit.
- Updated upload-intent reservation/finalization and the Storage insert policy to allow only school-scoped PDF/MP4 paths backed by an exact pending server-issued intent.
- Added in-app HTML5 video playback and permission-controlled download; video signed URLs last 30 minutes to support longer playback sessions.
- Enabled Practical Lessons for existing schools and in the default collection seed for new schools. Scripture remains gated.
- Verified Staging bucket settings, media constraints, upload RPC definitions, Storage policy, and that upload-intent/finalization RPCs cannot be executed by anon or authenticated clients.
- No sample schools, students, collections, resources, or upload intents were created. Authenticated upload/playback E2E tests remain pending because no authorized Staging test identity or school records are available.
- The first CI run caught a filename-sanitization issue; the fix is committed. The subsequent GitHub Actions run passed all 83 tests, JavaScript syntax checks, and the SchoolFlow build. Authenticated upload/playback E2E acceptance is still pending, so Phase 1 is not yet fully release-verified.

## Phase 2 Scripture reader status — 2026-12-25

- Added an in-app Scripture Library reader shared by the Student, Staff, and Parent Learn views.
- Bible: structured 66-book and chapter navigation using the public-domain World English Bible (WEB). It requests only the chapter selected by the reader from the free bible-api.com endpoint; it does not bulk-download the Bible. The service is rate-limited to 15 requests per 30 seconds and offers no availability guarantee, so previously opened chapters are cached locally.
- Qur'an: 114-surah and ayah navigation using the Arabic Uthmani text from Tanzil, served through AlQuran Cloud. The verse text is rendered without trimming or rewriting and is separately attributed to Tanzil. The source permits use/storage/display but requires the text remain unchanged and source credit be retained.
- English Qur'an translations are not bundled yet because the translator-specific redistribution terms have not been verified. The initial reader therefore presents the Arabic Uthmani text.
- Added within-chapter search, previous/next navigation, text-size controls, bookmarks, and per-signed-in-user reading position/bookmarks. Local storage provides an offline fallback; a Staging cloud-state table now synchronizes the signed-in user's position and bookmarks across devices within the active school.
- Chapter cache is bounded to the latest 20 chapter responses to avoid bulk downloading and to reduce repeat API calls. Uncached chapters require internet access.
- Added `learn_scripture_state` with per-school/per-user uniqueness, bounded JSON payloads, authenticated-only grants, and RLS enforcing the current user's school membership and Learn entitlement. The reader loads cloud state and upserts subsequent position/bookmark changes; local state remains available if cloud sync is unavailable.
- Applied and verified the Staging migration. RLS is enabled and exactly three own-row policies are present. No scripture text, student data, or sample records were inserted.
- Authenticated cross-device acceptance remains pending because Staging has no authorized school/user test identities. The code path and database policy are in place, but successful live synchronization between two sessions has not yet been demonstrated.
- Enabled the Scripture Library collection for existing and newly provisioned schools through a Staging migration and the default collection seed. No sample school data or scripture resource records were inserted.
- The latest GitHub Actions run passed all 86 automated tests, JavaScript syntax checks, and the SchoolFlow build, including the per-user persistence changes. Authenticated portal acceptance remains pending.

Sources:
- Bible text/source: https://ebible.org/eng-web/copyright.htm
- Bible chapter API terms and rate limit: https://bible-api.com/
- Qur'an text terms: https://alquran.cloud/terms-and-conditions
- Tanzil source: https://tanzil.net/

## Phase 4 classroom interaction status — 2026-12-25

- Added a Classroom entry in Learn with two areas: Class Discussions and Live Sessions.
- Added persistent class discussion posts and replies with real-time updates. School and class membership are enforced by RLS; students are restricted to their active class, teachers to assigned classes, and parents only when Parent Learn access is enabled.
- Discussion author identity, school, class, and role are set/guarded server-side. Teachers and school leadership can hide posts; non-staff cannot change moderation status or impersonate another author.
- Added student access to live meetings addressed to their active class. Staff can create/start student or parent class sessions; students can join only class_students sessions, while parents see class_parents sessions through the existing invitation rules.
- Reused the existing WebRTC meeting room, including its live chat and collaborative whiteboard, instead of creating a second video/whiteboard implementation.
- Added Staging migrations for class discussion tables, tenant/class RLS, realtime publication, student meeting visibility, and staff-only meeting management.
- Verified the new discussion tables have authenticated-only RLS policies, discussion helper functions are not executable by anon, and no discussion posts/replies or sample schools were created.
- The first classroom CI run caught one overly strict static test assertion; the assertion was corrected. The latest run passed all 86 tests, JavaScript syntax checks, and the SchoolFlow build, including the responsive layout and policy/index migrations.
- Authenticated classroom acceptance remains pending because Staging has no school, class, student, parent, or staff test records. No sample accounts or records were created.

## Phase 5 portal compatibility status — 2026-12-25

- Updated the Student Learn sign-in screen to use the same school-code + admission-number + password flow as the main Student Portal by invoking the existing student-login Edge Function and setting the returned Supabase session.
- Kept the existing student-email + password sign-in as an alternative, so current Learn users are not locked out.
- Admission-number password-reset guidance directs students to their school administrator; email-mode password reset remains available through Supabase email recovery.
- Parent and staff authentication flows were not changed.
- Updated classroom access to include subject-assigned teachers as well as homeroom teachers, matching the class list already supplied by the Learn bootstrap API.
- The latest pre-cloud-sync GitHub Actions run passed all 87 automated tests, JavaScript syntax checks, and the SchoolFlow build, including subject-teacher access and immutable discussion timestamps. The cloud-sync changes are awaiting their new CI run.
- No test identities, schools, classes, or students were created. Authenticated portal acceptance still needs an authorized Staging school and test accounts.

## Delivery phases

### Phase 0 — Baseline and compatibility
- Keep changes on the Staging feature branch and PR #38.
- Confirm current migrations, Storage policies, upload RPCs, API validators, and UI components before editing.
- Add automated tests for current PDF behavior and authorization invariants.
- Do not seed test data. Authenticated end-to-end checks require approved Staging test identities.

### Phase 1 — Practical video lessons
- Introduce a distinct video upload path; do not reuse PDF signature validation.
- Initial format: MP4 only, with a conservative 25 MiB file ceiling, subject to the school's remaining Learn storage quota.
- Verify MP4 container signature/structure server-side after upload; reject mismatched extension, MIME, size, or content.
- Store in the existing private Learn bucket with school-scoped object paths.
- Keep teacher class restrictions, leadership moderation, parent visibility rules, and short-lived signed playback URLs.
- Add an accessible, mobile-friendly player and clear low-bandwidth guidance. Do not autoplay.
- Record playback progress only if it can be added without collecting unnecessary tracking data.
- If the Free-plan upload or playback constraints make a usable video experience impractical, stop and present alternatives rather than adding a paid provider.

### Phase 2 — Scripture Library
- Implement Bible and Quran as separate, navigable text collections.
- Support book/chapter/verse and surah/ayah navigation, search, and reading position.
- Use only public-domain or appropriately licensed translations/texts. Record the edition, translation, source, and license.
- Do not bundle copyrighted translations or scrape text from unlicensed websites.
- Keep school-controlled visibility and age-appropriate presentation.

### Phase 3 — Presentations and learning documents
- Preferred first release: allow teachers to upload/export presentations as PDF, reusing the secure, verified PDF pipeline.
- Native PPT/PPTX support requires a safe conversion/rendering strategy and explicit validation of the ZIP-based Office format; do not simply whitelist the MIME type or file extension.
- Keep source/download permissions and moderation consistent with existing Learn rules.

### Phase 4 — Classroom interaction
- Implemented the class discussion board, role-scoped replies, teacher moderation, and realtime refresh.
- Integrated the existing live meeting room and whiteboard into Learn; added class_students audience support for students.
- Remaining: authenticated student/teacher/parent acceptance across different classes and schools, including meeting join, live chat, whiteboard, and parent opt-in.

### Phase 5 — Portal consistency and regression
- Reconcile student portal and Learn authentication routes while preserving existing admission-number sign-in.
- Verify Student, Staff, and Parent experiences separately.
- Run unit, API, migration, security, and build checks.
- Run authenticated E2E tests only with approved Staging test accounts.
- Check Supabase security/performance/health findings after schema changes.
- Keep PR #38 draft until the user explicitly approves review/merge. Do not deploy Learn to Production without separate explicit approval.

## Current blockers / facts to retain

- Before the Phase 1 migration, the Learn Storage bucket was private and PDF-only. It is now private, permits `application/pdf` and `video/mp4`, and retains `file_size_limit = 26214400` (25 MiB).
- PDF uploads remain validated with `%PDF-` signature checks. MP4 uploads now use a separate MP4 container signature check, server-side verification, matching MIME/path constraints, and the same 25 MiB quota ceiling. Changing only the bucket would not implement video safely.
- The current staging database has no school/student/Learn resource records. Do not interpret schema checks as proof of live role-based workflows.
- The practical-video collection is now enabled in Staging and its default seed. The Bible/Quran collection remains `is_coming_soon` until Phase 2.
- The current PDF workflow is the known-good path and must remain backward compatible.

## Acceptance criteria

A phase is complete only when:
1. The feature is reachable from the correct Student/Staff/Parent portal.
2. School, class, role, entitlement, moderation, and visibility rules are enforced server-side.
3. Files/content are private and access is time-limited or otherwise appropriately scoped.
4. Invalid, oversized, cross-school, unauthorized, and unapproved access cases are rejected.
5. Existing PDF upload, reader, bookmarks, progress, and download settings continue to work.
6. Automated checks pass and the remaining manual/authenticated checks are explicitly listed.
7. The change remains on Staging until the user separately approves Production release.
