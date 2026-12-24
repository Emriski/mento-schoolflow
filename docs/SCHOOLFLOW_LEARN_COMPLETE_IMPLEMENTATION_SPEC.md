# SchoolFlow Learn — Complete Implementation Specification

Status: implementation target for the existing SchoolFlow Learn feature branch  
Scope: Staging only; do not merge or deploy to production as part of this work.

## Product outcome

Complete SchoolFlow Learn as a premium, school-scoped digital learning library. It must build on the existing PDF library, collection hierarchy, moderation, entitlement checks, private storage, and role-based access. Do not replace or regress the existing PDF workflow.

The four first-class library areas are:

1. **E-books & Textbooks** — electronic textbooks, readers, class notes, worksheets, and approved study guides.
2. **Past Questions** — examination papers, marking schemes, and worked solutions, with relationships between companion files.
3. **Practical Lessons & Videos** — school/teacher-uploaded laboratory practical demonstrations, experiment walkthroughs, and supporting notes.
4. **Scripture Library** — browsable Bible and Quran reading experiences.

## Commercial boundary

- SchoolFlow Learn is a separate premium add-on per school.
- It is NOT included in the Standard SchoolFlow subscription (currently NGN 10,000 monthly / NGN 70,000 annually).
- Keep the existing separate `school_learn_entitlements` model and enforce it server-side on every Learn API and storage operation.
- Do not invent or hard-code a Learn add-on price. Keep price/plan configuration separate from the Standard plan and leave billing activation under the existing platform entitlement workflow.
- An inactive, expired, suspended, or not-yet-started Learn entitlement must not reveal library metadata, signed URLs, or files.

## Roles and access rules

- **School admin/head teacher:** manage collections, school settings, approve/reject/archive uploads, and manage access.
- **Teacher:** upload content only for classes they are assigned to (homeroom or subject assignment); see their own uploads and permitted school resources.
- **Student:** read approved content only for their own class and allowed school-wide resources.
- **Parent/guardian:** only see approved resources explicitly allowed for parent access and relevant to their linked child/class; parent access remains off unless enabled by school leadership.
- Preserve strict school tenant isolation. Never trust a client-supplied school ID, class ID, uploader ID, role, or entitlement.
- Keep private storage private. Use short-lived signed read URLs and server-authorized uploads. Do not expose service-role credentials in the browser.
- A resource pending review, rejected, archived, or outside the viewer's class scope must not be readable through either API or Storage.

## E-books and textbook experience

- Retain the current PDF upload, validation, moderation, reader, class/subject/level/year/term metadata, download controls, and companion links.
- Add useful reader navigation: page controls, zoom, fit-to-width, full-screen where supported, and clear loading/error states.
- Persist per-user bookmarks and reading progress (last page and completion state) without exposing one user's private reading activity to another.
- Search title, description, author/source, subject, tags, and indexed text when available. Do not claim full-text OCR for scanned PDFs unless OCR is actually implemented.
- Preserve source/license metadata. A school must identify whether a resource is school-authored, open-licensed, public-domain, or licensed/authorized by the school.

## Past questions

- Keep year, examination type, subject, education level, class, and term filters.
- Keep question paper ↔ marking scheme ↔ worked solution relationships.
- Students must not see teacher-only/admin-only resources or unapproved files.
- Ensure search and filters respect the same access rules as direct resource opening.

## Practical lessons and school-uploaded videos

- Turn the existing Practical Lessons & Videos collection into a working feature, not a coming-soon placeholder.
- Support school-authorized video uploads with metadata: title, description, subject, class/level, experiment/practical topic, safety notes, duration, source, license, and tags.
- Also support approved external video links as an optional format, but do not treat a link-only feature as a replacement for school-uploaded videos.
- Video files must use a private bucket and the same school/role/class/entitlement controls as PDFs. Do not make uploaded videos public.
- Implement server-side MIME/extension/signature validation, upload-intent reservation, per-school quota accounting, maximum file size and duration limits, short-lived signed playback URLs, and cleanup of abandoned/failed uploads.
- Keep video limits configurable by platform policy and Learn entitlement. Do not silently raise the existing 25 MB PDF limit or weaken its validation to accommodate videos.
- Use the browser's native video playback where suitable. Verify seeking/range playback and mobile behavior. If the current storage plan cannot safely support video bandwidth/size, stop and document the constraint rather than silently adding a paid provider or insecure public bucket.
- Provide upload progress, retryable errors, playback errors, captions/subtitles where available, and an optional transcript/teacher notes field.
- Apply moderation before student visibility. Teachers may submit; leadership approves unless the school has explicitly enabled trusted-teacher publishing.

## Scripture Library: Bible and Quran

- Turn Scripture Library into a real navigable reading area, not a generic PDF placeholder.
- Provide separate Bible and Quran entry points.
- Bible navigation: testament → book → chapter → verse; support chapter reading, verse selection, search, bookmarks, and reading progress.
- Quran navigation: surah → ayah; support surah reading, verse selection, search, bookmarks, and reading progress.
- Store translation/edition/language/translator/source/license metadata. Allow the school to choose available translations/editions.
- Do not bundle copyrighted translations or commercial editions without permission. Use public-domain or properly licensed texts, or allow a school to upload a text it is authorized to use. Preserve attribution and license notices.
- Keep scripture reading access scoped to the school's Learn entitlement and school policy. If multiple translations are available, make the selected edition visible to the reader.
- Search must be scoped to the selected corpus/edition and return book/chapter/verse or surah/ayah references.

## Shared library features

- Responsive desktop, tablet, and mobile layouts.
- Clear collection cards and breadcrumbs; consistent loading, empty, offline, and error states.
- Search and filters must work across the relevant resource types without leaking hidden resources.
- Bookmarks/favorites and per-user progress must be private to the authenticated user and school.
- School upload moderation queue, rejection reason, re-submit path, archive/delete safeguards, and audit metadata.
- Accessible labels, keyboard navigation, readable contrast, and usable controls on small screens.
- Avoid fake/demo content in production data. Use synthetic fixtures only in automated tests.

## Data and API design requirements

- Add additive migrations; do not rewrite or rename the existing Learn tables or migrations already applied to Staging.
- Model video assets and scripture corpora/editions cleanly. Use explicit resource/content types and MIME constraints; do not overload PDF-only columns with video or scripture payloads.
- Add per-user bookmark/progress records with composite school/user/resource or corpus references and strict same-school foreign keys.
- Enable RLS on every new exposed table. Revoke anon/PUBLIC access; grant only the minimum authenticated privileges required.
- For SECURITY DEFINER functions: use a private schema, explicit empty search_path, narrow EXECUTE grants, and authorization checks. Avoid introducing new public SECURITY DEFINER functions.
- Validate every write in the API, including ownership, school, assigned class, resource status, and entitlement. Never rely on frontend visibility alone.
- Keep server-issued upload intents, atomic quota reservation, finalization verification, and cleanup/rollback behavior for files.
- Preserve existing endpoint contracts unless a versioned/additive change is necessary.

## Cost and operational constraints

- Prefer existing Supabase and browser capabilities; do not add paid APIs, paid video processing, or external vendors without explicit approval.
- Check the actual Supabase project plan and global Storage limit before enabling uploads. Supabase documents a 50 MB global maximum on Free projects and 1 GB included storage; per-bucket limits cannot exceed the global limit. Never assume the current 5 GB per-school Learn quota means the Supabase project can physically store 5 GB on a Free plan. If project capacity is lower, enforce a safe aggregate platform quota and disclose the constraint rather than allowing schools to exceed it. See https://supabase.com/docs/guides/storage/uploads/file-limits and https://supabase.com/docs/guides/platform/manage-your-usage/storage-size.
- Make storage quotas and video limits visible to school admins.
- Avoid transcoding or background processing dependencies unless an approved provider and budget are supplied.
- Record storage usage accurately and release reservations on failed/cancelled/expired uploads.
- Do not increase the Standard subscription price or change Standard billing as part of this feature.

## Required implementation sequence

1. **Inventory and compatibility:** map existing Learn UI/API/schema/storage and identify exact extension points. Keep current PDF flow working.
2. **Shared reading records:** implement secure bookmarks and reading progress for PDFs and later scripture/video resources.
3. **Video vertical slice:** schema + private storage + upload intent + API + moderation + player + tests, Staging only.
4. **Scripture vertical slice:** edition/corpus schema + Bible/Quran navigation + licensed content import strategy + search/bookmarks/progress + tests.
5. **Unified UI and polish:** remove coming-soon states only when each area is genuinely usable; add empty/error/access states and mobile checks.
6. **Security and regression verification:** automated tests for tenant isolation, entitlements, role/class access, moderation, signed URLs, storage quotas, upload cleanup, and cross-user bookmarks/progress.
7. **Staging verification:** run migrations on Staging, run CI/build/tests, verify a real authorized staff/student/parent flow when test identities are available, and inspect logs/advisors. Do not bypass account-creation triggers or invent school data to force tests.
8. **Release gate:** keep PR draft and production untouched until all acceptance criteria pass and the owner explicitly approves release.

## Acceptance criteria

- Existing PDF upload, moderation, reader, class scoping, and downloads continue to work.
- Each of the four library areas is usable end-to-end; no unfinished area is represented as complete.
- A school can upload a practical video, leadership can moderate it, and an authorized student can play it from a private signed URL on mobile and desktop.
- Bible and Quran can be browsed and read with clear edition/translation attribution and licensing.
- A student cannot access another class's resource; a parent cannot access a resource unless school policy and linked-child scope allow it; a teacher cannot upload to an unassigned class.
- An inactive Learn entitlement blocks all Learn data and file access while leaving Standard SchoolFlow functionality unaffected.
- Bookmarks and progress are private per user and correctly scoped to the school.
- No public bucket, service-role leakage, paid dependency, or production change is introduced.
- CI, syntax checks, tests, Staging migration verification, and available end-to-end checks pass. Any unavailable E2E checks are explicitly reported rather than claimed.
