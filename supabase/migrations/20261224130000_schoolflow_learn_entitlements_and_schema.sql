-- SchoolFlow Learn: Hardened separate premium entitlement, extensible hierarchical library schema,
-- strict tenant isolation, role-scoped RLS using existing private.schoolflow_has_school_role,
-- atomic upload-intent reservation + cumulative storage quota accounting, and hardened SECURITY DEFINER RPCs.
-- Standard SchoolFlow subscriptions (public.school_subscriptions) are intentionally untouched.

begin;

create extension if not exists pgcrypto;
create schema if not exists private;

-- 1. Additive education_level on public.classes + composite unique keys for strict same-school FKs
alter table public.classes
  add column if not exists education_level text;

do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conname = 'classes_education_level_check'
      and conrelid = 'public.classes'::regclass
  ) then
    alter table public.classes
      add constraint classes_education_level_check
      check (
        education_level is null
        or education_level in ('nursery', 'primary', 'junior_secondary', 'senior_secondary', 'other')
      );
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conname = 'classes_id_school_id_key'
      and conrelid = 'public.classes'::regclass
  ) then
    alter table public.classes
      add constraint classes_id_school_id_key unique (id, school_id);
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conname = 'school_subjects_id_school_id_key'
      and conrelid = 'public.school_subjects'::regclass
  ) then
    alter table public.school_subjects
      add constraint school_subjects_id_school_id_key unique (id, school_id);
  end if;
end $$;

update public.classes
set education_level = case
  when pg_catalog.lower(name) ~ '(creche|playgroup|pre[-\s]?nursery|nursery|kg|kindergarten|reception)' then 'nursery'
  when pg_catalog.lower(name) ~ '(jss|js\s*[1-3]|junior\s*secondary|\bbasic\s*[7-9]\b|\bgrade\s*[7-9]\b)' then 'junior_secondary'
  when pg_catalog.lower(name) ~ '(sss|ss\s*[1-3]|senior\s*secondary|\bgrade\s*(10|11|12)\b)' then 'senior_secondary'
  when pg_catalog.lower(name) ~ '(primary|pry|\bbasic\s*[1-6]\b|\bgrade\s*[1-6]\b)' then 'primary'
  else 'other'
end
where education_level is null;

-- 2. Separate SchoolFlow Learn premium entitlement per school (never auto-included in Standard)
--    All file-size limits are consistently capped at 25 MB (26,214,400 bytes).
create table if not exists public.school_learn_entitlements (
  school_id uuid primary key references public.schools(id) on delete cascade,
  status text not null default 'inactive'
    check (status in ('inactive', 'trial', 'active', 'past_due', 'suspended', 'expired')),
  plan_code text not null default 'schoolflow_learn_addon',
  starts_at timestamptz,
  expires_at timestamptz,
  grace_ends_at timestamptz,
  storage_quota_bytes bigint not null default 5368709120
    check (storage_quota_bytes > 0 and storage_quota_bytes <= 1099511627776),
  used_storage_bytes bigint not null default 0
    check (used_storage_bytes >= 0),
  max_file_size_bytes bigint not null default 26214400
    check (max_file_size_bytes > 0 and max_file_size_bytes <= 26214400),
  allow_student_downloads boolean not null default false,
  allow_parent_access boolean not null default false,
  trusted_teacher_publishing boolean not null default false,
  notes text not null default '',
  updated_by uuid,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create index if not exists idx_school_learn_entitlements_status
  on public.school_learn_entitlements (status, starts_at, expires_at);

-- 3. Extensible collections table
create table if not exists public.learn_collections (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9_-]{1,63}$'),
  title text not null check (pg_catalog.char_length(pg_catalog.btrim(title)) between 2 and 120),
  description text not null default '',
  collection_type text not null default 'general'
    check (collection_type in ('ebooks', 'past_questions', 'practical_videos', 'scripture', 'general')),
  icon_key text not null default 'books',
  sort_order integer not null default 100,
  is_system boolean not null default false,
  is_active boolean not null default true,
  is_coming_soon boolean not null default false,
  parent_collection_id uuid,
  created_by uuid,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  unique (school_id, slug),
  unique (id, school_id)
);

do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conname = 'learn_collections_parent_fk'
      and conrelid = 'public.learn_collections'::regclass
  ) then
    alter table public.learn_collections
      add constraint learn_collections_parent_fk
      foreign key (parent_collection_id, school_id)
      references public.learn_collections (id, school_id)
      on delete set null (parent_collection_id);
  end if;
end $$;

create index if not exists idx_learn_collections_school_order
  on public.learn_collections (school_id, is_active, sort_order, title);

-- 4. Authorized server-issued upload intents (binds Storage uploads + reserves quota atomically)
create table if not exists public.learn_upload_intents (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  resource_id uuid not null,
  collection_id uuid not null,
  uploaded_by uuid not null,
  audience_scope text not null
    check (audience_scope in ('all_students', 'specific_classes', 'teachers_only', 'admin_only')),
  class_ids uuid[] not null default '{}'::uuid[],
  storage_bucket text not null default 'schoolflow-learn-files'
    check (storage_bucket = 'schoolflow-learn-files'),
  storage_path text not null unique,
  original_filename text not null,
  reserved_bytes bigint not null check (reserved_bytes > 0 and reserved_bytes <= 26214400),
  status text not null default 'pending'
    check (status in ('pending', 'finalized', 'cancelled', 'expired')),
  expires_at timestamptz not null default (pg_catalog.now() + interval '15 minutes'),
  finalized_at timestamptz,
  created_at timestamptz not null default pg_catalog.now(),
  unique (school_id, resource_id),
  foreign key (collection_id, school_id)
    references public.learn_collections (id, school_id)
    on delete cascade
);

create index if not exists idx_learn_upload_intents_school_status
  on public.learn_upload_intents (school_id, status, expires_at);
create index if not exists idx_learn_upload_intents_path_pending
  on public.learn_upload_intents (storage_path)
  where status = 'pending';

-- 5. Resources table (strict same-school collection & subject FKs, 25 MB ceiling)
create table if not exists public.learn_resources (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  collection_id uuid not null,
  title text not null check (pg_catalog.char_length(pg_catalog.btrim(title)) between 2 and 180),
  description text not null default '',
  resource_type text not null default 'pdf_book'
    check (resource_type in (
      'pdf_book',
      'past_question',
      'marking_scheme',
      'solution',
      'lesson_notes',
      'worksheet',
      'video_external',
      'scripture_ref'
    )),
  document_role text not null default 'primary'
    check (document_role in ('primary', 'question_paper', 'marking_scheme', 'solution', 'supplement')),
  education_level text not null default 'other'
    check (education_level in ('nursery', 'primary', 'junior_secondary', 'senior_secondary', 'other')),
  subject_id uuid,
  subject_name text not null default '',
  academic_year text not null default '',
  term_label text not null default '',
  exam_type text not null default '',
  author_or_source text not null default '',
  license_type text not null default 'school_authored'
    check (license_type in ('school_authored', 'open_educational_resource', 'public_domain', 'licensed_by_school')),
  tags text[] not null default '{}'::text[],
  audience_scope text not null default 'specific_classes'
    check (audience_scope in ('all_students', 'specific_classes', 'teachers_only', 'admin_only')),
  visible_to_parents boolean not null default false,
  allow_download boolean not null default false,
  approval_status text not null default 'pending_review'
    check (approval_status in ('pending_review', 'approved', 'rejected', 'archived')),
  rejection_reason text not null default '',
  storage_bucket text not null default 'schoolflow-learn-files'
    check (storage_bucket = 'schoolflow-learn-files'),
  storage_path text not null,
  original_filename text not null,
  mime_type text not null default 'application/pdf'
    check (mime_type in ('application/pdf')),
  file_size_bytes bigint not null check (file_size_bytes > 0 and file_size_bytes <= 26214400),
  page_count integer check (page_count is null or page_count > 0),
  uploaded_by uuid not null,
  approved_by uuid,
  approved_at timestamptz,
  search_vector tsvector generated always as (
    pg_catalog.setweight(pg_catalog.to_tsvector('english', coalesce(title, '')), 'A')
    || pg_catalog.setweight(
      pg_catalog.to_tsvector(
        'english',
        coalesce(subject_name, '') || ' ' || coalesce(exam_type, '') || ' ' || coalesce(academic_year, '')
      ),
      'B'
    )
    || pg_catalog.setweight(
      pg_catalog.to_tsvector(
        'english',
        coalesce(description, '') || ' ' || coalesce(author_or_source, '')
      ),
      'C'
    )
  ) stored,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  unique (id, school_id),
  unique (school_id, storage_path),
  foreign key (collection_id, school_id)
    references public.learn_collections (id, school_id)
    on delete restrict,
  foreign key (subject_id, school_id)
    references public.school_subjects (id, school_id)
    on delete set null (subject_id)
);

create index if not exists idx_learn_resources_school_browse
  on public.learn_resources (school_id, collection_id, approval_status, education_level, subject_name, academic_year);
create index if not exists idx_learn_resources_school_uploader
  on public.learn_resources (school_id, uploaded_by, approval_status, created_at desc);
create index if not exists idx_learn_resources_search
  on public.learn_resources using gin (search_vector);
create index if not exists idx_learn_resources_tags
  on public.learn_resources using gin (tags);

-- 6. Class visibility join table (strict same-school composite FKs)
create table if not exists public.learn_resource_classes (
  resource_id uuid not null,
  school_id uuid not null references public.schools(id) on delete cascade,
  class_id uuid not null,
  created_at timestamptz not null default pg_catalog.now(),
  primary key (resource_id, class_id),
  foreign key (resource_id, school_id)
    references public.learn_resources (id, school_id)
    on delete cascade,
  foreign key (class_id, school_id)
    references public.classes (id, school_id)
    on delete cascade
);

create index if not exists idx_learn_resource_classes_school_class
  on public.learn_resource_classes (school_id, class_id, resource_id);

-- 7. Resource relationship links (Question Paper <-> Marking Scheme <-> Solution)
create table if not exists public.learn_resource_links (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  source_resource_id uuid not null,
  target_resource_id uuid not null,
  link_type text not null default 'companion'
    check (link_type in ('marking_scheme', 'solution', 'companion', 'edition')),
  created_by uuid,
  created_at timestamptz not null default pg_catalog.now(),
  check (source_resource_id <> target_resource_id),
  unique (school_id, source_resource_id, target_resource_id, link_type),
  foreign key (source_resource_id, school_id)
    references public.learn_resources (id, school_id)
    on delete cascade,
  foreign key (target_resource_id, school_id)
    references public.learn_resources (id, school_id)
    on delete cascade
);

create index if not exists idx_learn_resource_links_source
  on public.learn_resource_links (school_id, source_resource_id);
create index if not exists idx_learn_resource_links_target
  on public.learn_resource_links (school_id, target_resource_id);

-- 8. Hardened private SECURITY DEFINER helpers (SET search_path = '', fully qualified)

-- 8a. Entitlement check: strictly enforces starts_at, expires_at, and grace_ends_at
create or replace function private.schoolflow_learn_access_allowed(p_school_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_ent public.school_learn_entitlements%rowtype;
  v_now timestamptz := pg_catalog.now();
begin
  if p_school_id is null then
    return false;
  end if;

  select * into v_ent
  from public.school_learn_entitlements e
  where e.school_id = p_school_id;

  if not found then
    return false;
  end if;

  -- Reject entitlements that have not started yet
  if v_ent.starts_at is not null and v_ent.starts_at > v_now then
    return false;
  end if;

  if v_ent.status in ('active', 'trial') then
    return v_ent.expires_at is null or v_ent.expires_at > v_now;
  end if;

  if v_ent.status = 'past_due' then
    return v_ent.grace_ends_at is not null and v_ent.grace_ends_at > v_now;
  end if;

  return false;
end;
$function$;

create or replace function private.schoolflow_learn_parent_access_allowed(p_school_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.school_learn_entitlements e
    where e.school_id = p_school_id
      and e.allow_parent_access = true
      and private.schoolflow_learn_access_allowed(p_school_id)
  );
$function$;

create or replace function private.schoolflow_learn_trusted_teacher(p_school_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce((
    select e.trusted_teacher_publishing
    from public.school_learn_entitlements e
    where e.school_id = p_school_id
  ), false);
$function$;

create or replace function private.schoolflow_teacher_assigned_to_class_for_uid(
  p_user_id uuid,
  p_school_id uuid,
  p_class_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select p_user_id is not null
    and p_school_id is not null
    and p_class_id is not null
    and (
      exists (
        select 1
        from public.classes c
        where c.id = p_class_id
          and c.school_id = p_school_id
          and c.teacher_id = p_user_id
      )
      or exists (
        select 1
        from public.class_subject_assignments csa
        where csa.class_id = p_class_id
          and csa.school_id = p_school_id
          and csa.teacher_id = p_user_id
      )
    );
$function$;

create or replace function private.schoolflow_teacher_assigned_to_class(
  p_school_id uuid,
  p_class_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select private.schoolflow_teacher_assigned_to_class_for_uid(
    (select auth.uid()),
    p_school_id,
    p_class_id
  );
$function$;

create or replace function private.schoolflow_uid_has_school_role(
  p_user_id uuid,
  p_school_id uuid,
  p_roles text[]
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select p_user_id is not null
    and p_school_id is not null
    and (
      exists (
        select 1
        from public.school_memberships sm
        where sm.school_id = p_school_id
          and sm.user_id = p_user_id
          and sm.status = 'active'
          and sm.role_key = any(p_roles)
      )
      or exists (
        select 1
        from public.profiles p
        where p.id = p_user_id
          and p.school_id = p_school_id
          and p.role = any(p_roles)
      )
      or (
        'admin' = any(p_roles)
        and exists (
          select 1
          from public.schools s
          join public.organization_memberships om
            on om.organization_id = s.organization_id
          where s.id = p_school_id
            and om.user_id = p_user_id
            and om.status = 'active'
            and om.role_key in ('organization_owner', 'organization_admin')
        )
      )
    );
$function$;

create or replace function private.schoolflow_student_active_class_id(p_school_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $function$
  select s.class_id
  from public.student_user_links sul
  join public.students s
    on s.id = sul.student_id
   and s.school_id = sul.school_id
  where sul.user_id = (select auth.uid())
    and sul.school_id = p_school_id
    and sul.status = 'active'
    and coalesce(s.active, true) = true
    and coalesce(s.admission_status, 'admitted') = 'admitted'
  order by sul.created_at asc
  limit 1;
$function$;

create or replace function private.schoolflow_parent_linked_class_ids(p_school_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $function$
  select distinct s.class_id
  from public.student_guardians sg
  join public.students s
    on s.id = sg.student_id
   and s.school_id = sg.school_id
  where sg.guardian_user_id = (select auth.uid())
    and sg.school_id = p_school_id
    and coalesce(s.active, true) = true
    and s.class_id is not null;
$function$;

create or replace function private.schoolflow_user_is_school_member(p_school_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select
    private.schoolflow_has_school_role(p_school_id, array['admin', 'head_teacher', 'teacher', 'student'])
    or exists (
      select 1
      from public.student_guardians sg
      where sg.guardian_user_id = (select auth.uid())
        and sg.school_id = p_school_id
    );
$function$;

-- 8b. Storage upload-intent verifier: checks exact pending non-expired intent, uploader, role, class assignment & entitlement
create or replace function private.schoolflow_learn_upload_intent_authorized(p_object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_intent public.learn_upload_intents%rowtype;
  v_uid uuid := (select auth.uid());
  v_cid uuid;
begin
  if v_uid is null or p_object_name is null or pg_catalog.btrim(p_object_name) = '' then
    return false;
  end if;

  select * into v_intent
  from public.learn_upload_intents i
  where i.storage_bucket = 'schoolflow-learn-files'
    and i.storage_path = p_object_name
    and i.uploaded_by = v_uid
    and i.status = 'pending'
    and i.expires_at > pg_catalog.now();

  if not found then
    return false;
  end if;

  if pg_catalog.split_part(p_object_name, '/', 1) <> v_intent.school_id::text then
    return false;
  end if;

  if not private.schoolflow_learn_access_allowed(v_intent.school_id) then
    return false;
  end if;

  if private.schoolflow_has_school_role(v_intent.school_id, array['admin', 'head_teacher']) then
    return true;
  end if;

  if private.schoolflow_has_school_role(v_intent.school_id, array['teacher']) then
    if v_intent.audience_scope = 'teachers_only' then
      return true;
    end if;
    if v_intent.audience_scope = 'specific_classes' then
      if coalesce(pg_catalog.cardinality(v_intent.class_ids), 0) = 0 then
        return false;
      end if;
      foreach v_cid in array v_intent.class_ids loop
        if not private.schoolflow_teacher_assigned_to_class(v_intent.school_id, v_cid) then
          return false;
        end if;
      end loop;
      return true;
    end if;
  end if;

  return false;
end;
$function$;

-- 8c. Trigger to keep school_learn_entitlements.used_storage_bytes accurate on insert/update/delete
create or replace function private.schoolflow_sync_learn_storage_usage()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_school_id uuid;
  v_used bigint;
begin
  v_school_id := case when tg_op = 'DELETE' then old.school_id else new.school_id end;
  if v_school_id is null then
    return coalesce(new, old);
  end if;

  select coalesce(pg_catalog.sum(r.file_size_bytes), 0)::bigint
    into v_used
  from public.learn_resources r
  where r.school_id = v_school_id
    and r.approval_status <> 'archived';

  update public.school_learn_entitlements
  set
    used_storage_bytes = v_used,
    updated_at = pg_catalog.now()
  where school_id = v_school_id;

  return coalesce(new, old);
end;
$function$;

drop trigger if exists trg_learn_resources_sync_storage_usage on public.learn_resources;
create trigger trg_learn_resources_sync_storage_usage
  after insert or update of approval_status, file_size_bytes or delete
  on public.learn_resources
  for each row
  execute function private.schoolflow_sync_learn_storage_usage();

-- 9. Restrict student subject and class-assignment visibility to their own active class ONLY
drop policy if exists "class_subject_assignments_select_student" on public.class_subject_assignments;
create policy "class_subject_assignments_select_student"
  on public.class_subject_assignments
  for select
  to authenticated
  using (
    private.schoolflow_has_school_role(school_id, array['student'])
    and class_id = private.schoolflow_student_active_class_id(school_id)
  );

drop policy if exists "school_subjects_select_student" on public.school_subjects;
create policy "school_subjects_select_student"
  on public.school_subjects
  for select
  to authenticated
  using (
    private.schoolflow_has_school_role(school_id, array['student'])
    and exists (
      select 1
      from public.class_subject_assignments csa
      where csa.school_id = public.school_subjects.school_id
        and csa.subject_id = public.school_subjects.id
        and csa.class_id = private.schoolflow_student_active_class_id(public.school_subjects.school_id)
    )
  );

-- 10. Enable RLS on all SchoolFlow Learn tables
alter table public.school_learn_entitlements enable row level security;
alter table public.learn_collections enable row level security;
alter table public.learn_upload_intents enable row level security;
alter table public.learn_resources enable row level security;
alter table public.learn_resource_classes enable row level security;
alter table public.learn_resource_links enable row level security;

-- 10a. Entitlements RLS: readable by school members; writes via RPC/service_role only
drop policy if exists "learn_entitlements_select_member" on public.school_learn_entitlements;
create policy "learn_entitlements_select_member"
  on public.school_learn_entitlements
  for select
  to authenticated
  using (private.schoolflow_user_is_school_member(school_id));

-- 10b. RESTRICTIVE entitlement gate on every SchoolFlow Learn content table
drop policy if exists "learn_collections_require_entitlement" on public.learn_collections;
create policy "learn_collections_require_entitlement"
  on public.learn_collections
  as restrictive
  for all
  to authenticated
  using (private.schoolflow_learn_access_allowed(school_id))
  with check (private.schoolflow_learn_access_allowed(school_id));

drop policy if exists "learn_upload_intents_require_entitlement" on public.learn_upload_intents;
create policy "learn_upload_intents_require_entitlement"
  on public.learn_upload_intents
  as restrictive
  for all
  to authenticated
  using (private.schoolflow_learn_access_allowed(school_id))
  with check (private.schoolflow_learn_access_allowed(school_id));

drop policy if exists "learn_resources_require_entitlement" on public.learn_resources;
create policy "learn_resources_require_entitlement"
  on public.learn_resources
  as restrictive
  for all
  to authenticated
  using (private.schoolflow_learn_access_allowed(school_id))
  with check (private.schoolflow_learn_access_allowed(school_id));

drop policy if exists "learn_resource_classes_require_entitlement" on public.learn_resource_classes;
create policy "learn_resource_classes_require_entitlement"
  on public.learn_resource_classes
  as restrictive
  for all
  to authenticated
  using (private.schoolflow_learn_access_allowed(school_id))
  with check (private.schoolflow_learn_access_allowed(school_id));

drop policy if exists "learn_resource_links_require_entitlement" on public.learn_resource_links;
create policy "learn_resource_links_require_entitlement"
  on public.learn_resource_links
  as restrictive
  for all
  to authenticated
  using (private.schoolflow_learn_access_allowed(school_id))
  with check (private.schoolflow_learn_access_allowed(school_id));

-- 10c. Upload intents RLS: SELECT only for own/leadership visibility; NO direct client INSERT/UPDATE/DELETE
drop policy if exists "learn_upload_intents_select_own_or_leadership" on public.learn_upload_intents;
create policy "learn_upload_intents_select_own_or_leadership"
  on public.learn_upload_intents
  for select
  to authenticated
  using (
    (
      uploaded_by = (select auth.uid())
      and private.schoolflow_has_school_role(school_id, array['admin', 'head_teacher', 'teacher'])
    )
    or private.schoolflow_has_school_role(school_id, array['admin', 'head_teacher'])
  );

-- 10d. Collections policies
drop policy if exists "learn_collections_select_members" on public.learn_collections;
create policy "learn_collections_select_members"
  on public.learn_collections
  for select
  to authenticated
  using (
    private.schoolflow_has_school_role(school_id, array['admin', 'head_teacher'])
    or (
      is_active = true
      and private.schoolflow_has_school_role(school_id, array['teacher', 'student'])
    )
    or (
      is_active = true
      and private.schoolflow_learn_parent_access_allowed(school_id)
      and exists (
        select 1
        from public.student_guardians sg
        where sg.guardian_user_id = (select auth.uid())
          and sg.school_id = public.learn_collections.school_id
      )
    )
  );

drop policy if exists "learn_collections_manage_leadership" on public.learn_collections;
create policy "learn_collections_manage_leadership"
  on public.learn_collections
  for all
  to authenticated
  using (private.schoolflow_has_school_role(school_id, array['admin', 'head_teacher']))
  with check (private.schoolflow_has_school_role(school_id, array['admin', 'head_teacher']));

-- 10e. Resources policies
--      NOTE: Direct client INSERT is intentionally omitted so every uploaded resource MUST pass
--      server-side PDF byte verification and atomic quota finalization via schoolflow_finalize_learn_upload.
drop policy if exists "learn_resources_select_leadership" on public.learn_resources;
create policy "learn_resources_select_leadership"
  on public.learn_resources
  for select
  to authenticated
  using (private.schoolflow_has_school_role(school_id, array['admin', 'head_teacher']));

drop policy if exists "learn_resources_select_teacher" on public.learn_resources;
create policy "learn_resources_select_teacher"
  on public.learn_resources
  for select
  to authenticated
  using (
    private.schoolflow_has_school_role(school_id, array['teacher'])
    and (
      uploaded_by = (select auth.uid())
      or (approval_status = 'approved' and audience_scope <> 'admin_only')
    )
  );

drop policy if exists "learn_resources_select_student" on public.learn_resources;
create policy "learn_resources_select_student"
  on public.learn_resources
  for select
  to authenticated
  using (
    private.schoolflow_has_school_role(school_id, array['student'])
    and approval_status = 'approved'
    and (
      audience_scope = 'all_students'
      or (
        audience_scope = 'specific_classes'
        and exists (
          select 1
          from public.learn_resource_classes lrc
          where lrc.resource_id = public.learn_resources.id
            and lrc.school_id = public.learn_resources.school_id
            and lrc.class_id = private.schoolflow_student_active_class_id(public.learn_resources.school_id)
        )
      )
    )
  );

drop policy if exists "learn_resources_select_parent" on public.learn_resources;
create policy "learn_resources_select_parent"
  on public.learn_resources
  for select
  to authenticated
  using (
    private.schoolflow_learn_parent_access_allowed(school_id)
    and approval_status = 'approved'
    and visible_to_parents = true
    and audience_scope in ('all_students', 'specific_classes')
    and (
      (
        audience_scope = 'all_students'
        and exists (
          select 1
          from public.student_guardians sg
          where sg.guardian_user_id = (select auth.uid())
            and sg.school_id = public.learn_resources.school_id
        )
      )
      or (
        audience_scope = 'specific_classes'
        and exists (
          select 1
          from public.learn_resource_classes lrc
          where lrc.resource_id = public.learn_resources.id
            and lrc.school_id = public.learn_resources.school_id
            and lrc.class_id in (select private.schoolflow_parent_linked_class_ids(public.learn_resources.school_id))
        )
      )
    )
  );

drop policy if exists "learn_resources_update_leadership" on public.learn_resources;
create policy "learn_resources_update_leadership"
  on public.learn_resources
  for update
  to authenticated
  using (private.schoolflow_has_school_role(school_id, array['admin', 'head_teacher']))
  with check (private.schoolflow_has_school_role(school_id, array['admin', 'head_teacher']));

drop policy if exists "learn_resources_delete_leadership" on public.learn_resources;
create policy "learn_resources_delete_leadership"
  on public.learn_resources
  for delete
  to authenticated
  using (private.schoolflow_has_school_role(school_id, array['admin', 'head_teacher']));

drop policy if exists "learn_resources_update_teacher_own_pending" on public.learn_resources;
create policy "learn_resources_update_teacher_own_pending"
  on public.learn_resources
  for update
  to authenticated
  using (
    private.schoolflow_has_school_role(school_id, array['teacher'])
    and uploaded_by = (select auth.uid())
    and approval_status in ('pending_review', 'rejected')
  )
  with check (
    private.schoolflow_has_school_role(school_id, array['teacher'])
    and uploaded_by = (select auth.uid())
    and audience_scope in ('specific_classes', 'teachers_only')
    and approval_status = 'pending_review'
  );

-- 10f. Resource classes policies
drop policy if exists "learn_resource_classes_select_visible" on public.learn_resource_classes;
create policy "learn_resource_classes_select_visible"
  on public.learn_resource_classes
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.learn_resources r
      where r.id = public.learn_resource_classes.resource_id
        and r.school_id = public.learn_resource_classes.school_id
    )
  );

drop policy if exists "learn_resource_classes_manage_leadership" on public.learn_resource_classes;
create policy "learn_resource_classes_manage_leadership"
  on public.learn_resource_classes
  for all
  to authenticated
  using (private.schoolflow_has_school_role(school_id, array['admin', 'head_teacher']))
  with check (private.schoolflow_has_school_role(school_id, array['admin', 'head_teacher']));

-- 10g. Resource links policies
drop policy if exists "learn_resource_links_select_visible" on public.learn_resource_links;
create policy "learn_resource_links_select_visible"
  on public.learn_resource_links
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.learn_resources s
      where s.id = public.learn_resource_links.source_resource_id
        and s.school_id = public.learn_resource_links.school_id
    )
    and exists (
      select 1
      from public.learn_resources t
      where t.id = public.learn_resource_links.target_resource_id
        and t.school_id = public.learn_resource_links.school_id
    )
  );

drop policy if exists "learn_resource_links_manage_leadership" on public.learn_resource_links;
create policy "learn_resource_links_manage_leadership"
  on public.learn_resource_links
  for all
  to authenticated
  using (private.schoolflow_has_school_role(school_id, array['admin', 'head_teacher']))
  with check (private.schoolflow_has_school_role(school_id, array['admin', 'head_teacher']));

-- 11. Hardened atomic RPCs (SET search_path = '', fully qualified)

-- 11a. Seed default SchoolFlow Learn collections for a school (idempotent)
create or replace function public.schoolflow_seed_default_learn_collections(p_school_id uuid)
returns setof public.learn_collections
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_school_id is null then
    raise exception 'School ID is required.';
  end if;

  if auth.role() <> 'service_role' then
    if not private.schoolflow_has_school_role(p_school_id, array['admin', 'head_teacher']) then
      raise exception 'Only school administrators or head teachers can initialize library collections.';
    end if;
    if not private.schoolflow_learn_access_allowed(p_school_id) then
      raise exception 'SchoolFlow Learn is not active for this school.';
    end if;
  end if;

  insert into public.learn_collections (
    school_id, slug, title, description, collection_type, icon_key, sort_order, is_system, is_active, is_coming_soon, created_by
  )
  values
    (
      p_school_id,
      'ebooks',
      'E-books & Textbooks',
      'Curriculum textbooks, class readers, and school-authored study guides organized by level, class, and subject.',
      'ebooks',
      'books',
      10,
      true,
      true,
      false,
      auth.uid()
    ),
    (
      p_school_id,
      'past-questions',
      'Past Questions',
      'Past examination papers, marking schemes, and worked solutions organized by level, class, subject, year, and term.',
      'past_questions',
      'exam',
      20,
      true,
      true,
      false,
      auth.uid()
    ),
    (
      p_school_id,
      'practical-lessons',
      'Practical Lessons & Videos',
      'Science experiments, lab demonstrations, and structured video walkthroughs.',
      'practical_videos',
      'lab',
      30,
      true,
      true,
      true,
      auth.uid()
    ),
    (
      p_school_id,
      'scripture-library',
      'Scripture Library',
      'Structured religious studies and school-provided reference texts.',
      'scripture',
      'scroll',
      40,
      true,
      true,
      true,
      auth.uid()
    )
  on conflict (school_id, slug) do nothing;

  return query
  select *
  from public.learn_collections c
  where c.school_id = p_school_id
  order by c.sort_order asc, c.title asc;
end;
$function$;

-- 11b. Atomic upload-intent reservation + concurrency-safe cumulative storage quota lock (service_role only)
create or replace function public.schoolflow_reserve_learn_upload_intent(
  p_school_id uuid,
  p_resource_id uuid,
  p_collection_id uuid,
  p_uploaded_by uuid,
  p_audience_scope text,
  p_class_ids uuid[],
  p_storage_path text,
  p_original_filename text,
  p_file_size_bytes bigint,
  p_ttl_seconds integer default 900
)
returns public.learn_upload_intents
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_ent public.school_learn_entitlements%rowtype;
  v_intent public.learn_upload_intents%rowtype;
  v_now timestamptz := pg_catalog.now();
  v_effective_max bigint;
  v_committed bigint;
  v_reserved bigint;
  v_cid uuid;
  v_is_leadership boolean;
  v_is_teacher boolean;
  v_ttl integer := greatest(60, least(coalesce(p_ttl_seconds, 900), 1800));
begin
  if auth.role() <> 'service_role' then
    raise exception 'Upload intent reservation requires server authorization.';
  end if;

  if p_school_id is null or p_resource_id is null or p_collection_id is null or p_uploaded_by is null then
    raise exception 'Missing required upload intent identifiers.';
  end if;

  -- Row-level lock on school entitlement serializes concurrent uploads for this school
  select * into v_ent
  from public.school_learn_entitlements e
  where e.school_id = p_school_id
  for update;

  if not found or not private.schoolflow_learn_access_allowed(p_school_id) then
    raise exception 'LEARN_ENTITLEMENT_REQUIRED: SchoolFlow Learn is not active for this school.';
  end if;

  v_is_leadership := private.schoolflow_uid_has_school_role(p_uploaded_by, p_school_id, array['admin', 'head_teacher']);
  v_is_teacher := private.schoolflow_uid_has_school_role(p_uploaded_by, p_school_id, array['teacher']);

  if not (v_is_leadership or v_is_teacher) then
    raise exception 'Only authorized school staff can upload learning resources.';
  end if;

  if not exists (
    select 1
    from public.learn_collections c
    where c.id = p_collection_id
      and c.school_id = p_school_id
      and c.is_active = true
      and c.is_coming_soon = false
  ) then
    raise exception 'Selected library collection is not available for uploads.';
  end if;

  if p_audience_scope not in ('all_students', 'specific_classes', 'teachers_only', 'admin_only') then
    raise exception 'Invalid audience scope.';
  end if;

  if p_audience_scope = 'specific_classes' then
    if coalesce(pg_catalog.cardinality(p_class_ids), 0) = 0 then
      raise exception 'At least one class must be selected.';
    end if;
    foreach v_cid in array p_class_ids loop
      if not exists (
        select 1
        from public.classes c
        where c.id = v_cid
          and c.school_id = p_school_id
      ) then
        raise exception 'Selected class does not belong to this school.';
      end if;
      if not v_is_leadership and not private.schoolflow_teacher_assigned_to_class_for_uid(p_uploaded_by, p_school_id, v_cid) then
        raise exception 'Teachers can only upload resources for classes they are assigned to teach.';
      end if;
    end loop;
  elsif not v_is_leadership and p_audience_scope <> 'teachers_only' then
    raise exception 'Teachers can only upload for assigned classes or teachers only.';
  end if;

  if pg_catalog.split_part(coalesce(p_storage_path, ''), '/', 1) <> p_school_id::text
     or pg_catalog.lower(coalesce(p_storage_path, '')) not like '%.pdf' then
    raise exception 'Invalid PDF storage path for this school.';
  end if;

  v_effective_max := least(v_ent.max_file_size_bytes, 26214400::bigint);
  if p_file_size_bytes is null or p_file_size_bytes <= 0 or p_file_size_bytes > v_effective_max then
    raise exception 'LEARN_INVALID_FILE: PDF size must be between 1 byte and % bytes.', v_effective_max;
  end if;

  -- Expire stale pending intents before checking quota
  update public.learn_upload_intents
  set status = 'expired'
  where school_id = p_school_id
    and status = 'pending'
    and expires_at <= v_now;

  select coalesce(pg_catalog.sum(r.file_size_bytes), 0)::bigint
    into v_committed
  from public.learn_resources r
  where r.school_id = p_school_id
    and r.approval_status <> 'archived';

  select coalesce(pg_catalog.sum(i.reserved_bytes), 0)::bigint
    into v_reserved
  from public.learn_upload_intents i
  where i.school_id = p_school_id
    and i.status = 'pending'
    and i.expires_at > v_now;

  if (v_committed + v_reserved + p_file_size_bytes) > v_ent.storage_quota_bytes then
    raise exception 'LEARN_QUOTA_EXCEEDED: This upload would exceed your school''s SchoolFlow Learn storage quota.';
  end if;

  update public.school_learn_entitlements
  set used_storage_bytes = v_committed,
      updated_at = v_now
  where school_id = p_school_id;

  insert into public.learn_upload_intents (
    school_id,
    resource_id,
    collection_id,
    uploaded_by,
    audience_scope,
    class_ids,
    storage_bucket,
    storage_path,
    original_filename,
    reserved_bytes,
    status,
    expires_at
  )
  values (
    p_school_id,
    p_resource_id,
    p_collection_id,
    p_uploaded_by,
    p_audience_scope,
    coalesce(p_class_ids, '{}'::uuid[]),
    'schoolflow-learn-files',
    p_storage_path,
    p_original_filename,
    p_file_size_bytes,
    'pending',
    v_now + pg_catalog.make_interval(secs => v_ttl)
  )
  returning * into v_intent;

  return v_intent;
end;
$function$;

-- 11c. Atomic finalize upload: verifies matching pending intent, re-checks actual size & quota, inserts resource + classes (service_role only)
create or replace function public.schoolflow_finalize_learn_upload(
  p_school_id uuid,
  p_resource_id uuid,
  p_uploaded_by uuid,
  p_storage_path text,
  p_actual_file_size_bytes bigint,
  p_title text,
  p_description text,
  p_resource_type text,
  p_document_role text,
  p_education_level text,
  p_subject_id uuid,
  p_subject_name text,
  p_academic_year text,
  p_term_label text,
  p_exam_type text,
  p_author_or_source text,
  p_license_type text,
  p_tags text[],
  p_visible_to_parents boolean,
  p_allow_download boolean,
  p_approval_status text,
  p_approved_by uuid,
  p_approved_at timestamptz
)
returns public.learn_resources
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_ent public.school_learn_entitlements%rowtype;
  v_intent public.learn_upload_intents%rowtype;
  v_created public.learn_resources%rowtype;
  v_now timestamptz := pg_catalog.now();
  v_effective_max bigint;
  v_committed bigint;
  v_other_reserved bigint;
  v_cid uuid;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Finalizing an upload requires server authorization.';
  end if;

  -- Lock school entitlement first for consistent lock ordering
  select * into v_ent
  from public.school_learn_entitlements e
  where e.school_id = p_school_id
  for update;

  if not found or not private.schoolflow_learn_access_allowed(p_school_id) then
    raise exception 'LEARN_ENTITLEMENT_REQUIRED: SchoolFlow Learn is not active for this school.';
  end if;

  select * into v_intent
  from public.learn_upload_intents i
  where i.school_id = p_school_id
    and i.resource_id = p_resource_id
    and i.uploaded_by = p_uploaded_by
    and i.storage_path = p_storage_path
    and i.status = 'pending'
  for update;

  if not found then
    raise exception 'LEARN_INTENT_INVALID: No pending upload authorization found for this file.';
  end if;

  -- Do not update the intent and then raise: PostgreSQL rolls back all
  -- changes in this function when an exception escapes. The API releases the
  -- reservation through schoolflow_release_learn_upload_intent after this RPC fails.
  if v_intent.expires_at <= v_now then
    raise exception 'LEARN_INTENT_EXPIRED: Upload authorization expired before completion.';
  end if;

  v_effective_max := least(v_ent.max_file_size_bytes, 26214400::bigint);
  if p_actual_file_size_bytes is null or p_actual_file_size_bytes <= 0 or p_actual_file_size_bytes > v_effective_max then
    raise exception 'LEARN_INVALID_FILE: Uploaded PDF exceeds maximum allowed size.';
  end if;

  -- Expire other stale intents and verify actual size against cumulative quota
  update public.learn_upload_intents
  set status = 'expired'
  where school_id = p_school_id
    and id <> v_intent.id
    and status = 'pending'
    and expires_at <= v_now;

  select coalesce(pg_catalog.sum(r.file_size_bytes), 0)::bigint
    into v_committed
  from public.learn_resources r
  where r.school_id = p_school_id
    and r.approval_status <> 'archived';

  select coalesce(pg_catalog.sum(i.reserved_bytes), 0)::bigint
    into v_other_reserved
  from public.learn_upload_intents i
  where i.school_id = p_school_id
    and i.id <> v_intent.id
    and i.status = 'pending'
    and i.expires_at > v_now;

  if (v_committed + v_other_reserved + p_actual_file_size_bytes) > v_ent.storage_quota_bytes then
    -- Reservation release is performed by the API after this transaction aborts.
    raise exception 'LEARN_QUOTA_EXCEEDED: Uploaded PDF exceeds your school''s remaining storage quota.';
  end if;

  insert into public.learn_resources (
    id,
    school_id,
    collection_id,
    title,
    description,
    resource_type,
    document_role,
    education_level,
    subject_id,
    subject_name,
    academic_year,
    term_label,
    exam_type,
    author_or_source,
    license_type,
    tags,
    audience_scope,
    visible_to_parents,
    allow_download,
    approval_status,
    rejection_reason,
    storage_bucket,
    storage_path,
    original_filename,
    mime_type,
    file_size_bytes,
    uploaded_by,
    approved_by,
    approved_at
  )
  values (
    v_intent.resource_id,
    p_school_id,
    v_intent.collection_id,
    p_title,
    coalesce(p_description, ''),
    p_resource_type,
    p_document_role,
    p_education_level,
    p_subject_id,
    coalesce(p_subject_name, ''),
    coalesce(p_academic_year, ''),
    coalesce(p_term_label, ''),
    coalesce(p_exam_type, ''),
    coalesce(p_author_or_source, ''),
    p_license_type,
    coalesce(p_tags, '{}'::text[]),
    v_intent.audience_scope,
    coalesce(p_visible_to_parents, false),
    coalesce(p_allow_download, false),
    p_approval_status,
    '',
    v_intent.storage_bucket,
    v_intent.storage_path,
    v_intent.original_filename,
    'application/pdf',
    p_actual_file_size_bytes,
    v_intent.uploaded_by,
    p_approved_by,
    p_approved_at
  )
  returning * into v_created;

  if v_intent.audience_scope = 'specific_classes' and coalesce(pg_catalog.cardinality(v_intent.class_ids), 0) > 0 then
    foreach v_cid in array v_intent.class_ids loop
      insert into public.learn_resource_classes (resource_id, school_id, class_id)
      values (v_created.id, p_school_id, v_cid)
      on conflict (resource_id, class_id) do nothing;
    end loop;
  end if;

  update public.learn_upload_intents
  set status = 'finalized',
      finalized_at = v_now
  where id = v_intent.id;

  return v_created;
end;
$function$;

-- 11d. Release/cancel a failed or rejected upload intent so reserved quota is immediately freed (service_role only)
create or replace function public.schoolflow_release_learn_upload_intent(
  p_school_id uuid,
  p_resource_id uuid,
  p_status text default 'cancelled'
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_status text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_status, 'cancelled')));
begin
  if auth.role() <> 'service_role' then
    raise exception 'Releasing an upload intent requires server authorization.';
  end if;

  if v_status not in ('cancelled', 'expired') then
    v_status := 'cancelled';
  end if;

  update public.learn_upload_intents
  set status = v_status
  where school_id = p_school_id
    and resource_id = p_resource_id
    and status = 'pending';

  return found;
end;
$function$;

-- 11e. Admin/Head Teacher moderation RPC (approve / reject / archive / restore + quota guard on un-archive)
create or replace function public.schoolflow_review_learn_resource(
  p_resource_id uuid,
  p_decision text,
  p_reason text default ''
)
returns public.learn_resources
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_res public.learn_resources%rowtype;
  v_ent public.school_learn_entitlements%rowtype;
  v_clean_decision text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_decision, '')));
  v_now timestamptz := pg_catalog.now();
  v_committed bigint;
  v_reserved bigint;
begin
  if v_clean_decision not in ('approved', 'rejected', 'archived', 'pending_review') then
    raise exception 'Invalid review decision.';
  end if;

  select * into v_res
  from public.learn_resources r
  where r.id = p_resource_id;

  if not found then
    raise exception 'Resource not found.';
  end if;

  if auth.role() <> 'service_role' then
    if not private.schoolflow_has_school_role(v_res.school_id, array['admin', 'head_teacher']) then
      raise exception 'Only school administrators or head teachers can review library resources.';
    end if;
  end if;

  if not private.schoolflow_learn_access_allowed(v_res.school_id) then
    raise exception 'SchoolFlow Learn is not active for this school.';
  end if;

  -- If restoring an archived resource, lock entitlement & ensure quota is not exceeded
  if v_res.approval_status = 'archived' and v_clean_decision <> 'archived' then
    select * into v_ent
    from public.school_learn_entitlements e
    where e.school_id = v_res.school_id
    for update;

    select coalesce(pg_catalog.sum(r.file_size_bytes), 0)::bigint
      into v_committed
    from public.learn_resources r
    where r.school_id = v_res.school_id
      and r.approval_status <> 'archived';

    select coalesce(pg_catalog.sum(i.reserved_bytes), 0)::bigint
      into v_reserved
    from public.learn_upload_intents i
    where i.school_id = v_res.school_id
      and i.status = 'pending'
      and i.expires_at > v_now;

    if (v_committed + v_reserved + v_res.file_size_bytes) > v_ent.storage_quota_bytes then
      raise exception 'LEARN_QUOTA_EXCEEDED: Restoring this archived resource would exceed your school''s storage quota.';
    end if;
  end if;

  update public.learn_resources
  set
    approval_status = v_clean_decision,
    rejection_reason = case
      when v_clean_decision = 'rejected' then pg_catalog.left(pg_catalog.btrim(coalesce(p_reason, '')), 500)
      else ''
    end,
    approved_by = case when v_clean_decision = 'approved' then auth.uid() else approved_by end,
    approved_at = case when v_clean_decision = 'approved' then v_now else approved_at end,
    updated_at = v_now
  where id = p_resource_id
  returning * into v_res;

  return v_res;
end;
$function$;

-- 11f. Admin-only operational settings update (cannot self-activate entitlement status)
create or replace function public.schoolflow_update_learn_settings(
  p_school_id uuid,
  p_allow_student_downloads boolean default null,
  p_allow_parent_access boolean default null,
  p_trusted_teacher_publishing boolean default null
)
returns public.school_learn_entitlements
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_ent public.school_learn_entitlements%rowtype;
begin
  if p_school_id is null then
    raise exception 'School ID is required.';
  end if;

  if auth.role() <> 'service_role' then
    if not private.schoolflow_has_school_role(p_school_id, array['admin']) then
      raise exception 'Only school administrators can update SchoolFlow Learn settings.';
    end if;
  end if;

  if not private.schoolflow_learn_access_allowed(p_school_id) then
    raise exception 'SchoolFlow Learn must be active to update settings.';
  end if;

  update public.school_learn_entitlements
  set
    allow_student_downloads = coalesce(p_allow_student_downloads, allow_student_downloads),
    allow_parent_access = coalesce(p_allow_parent_access, allow_parent_access),
    trusted_teacher_publishing = coalesce(p_trusted_teacher_publishing, trusted_teacher_publishing),
    updated_by = auth.uid(),
    updated_at = pg_catalog.now()
  where school_id = p_school_id
  returning * into v_ent;

  return v_ent;
end;
$function$;

-- 11g. Platform-owner / service_role entitlement provisioning RPC (25 MB ceiling enforced)
create or replace function public.schoolflow_set_learn_entitlement(
  p_school_id uuid,
  p_status text,
  p_starts_at timestamptz default pg_catalog.now(),
  p_expires_at timestamptz default null,
  p_grace_ends_at timestamptz default null,
  p_storage_quota_bytes bigint default 5368709120,
  p_max_file_size_bytes bigint default 26214400,
  p_notes text default ''
)
returns public.school_learn_entitlements
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_ent public.school_learn_entitlements%rowtype;
  v_status text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_status, 'inactive')));
  v_max_file bigint := least(greatest(coalesce(p_max_file_size_bytes, 26214400), 1), 26214400);
begin
  if auth.role() <> 'service_role' then
    raise exception 'Entitlement provisioning requires platform authorization.';
  end if;

  if v_status not in ('inactive', 'trial', 'active', 'past_due', 'suspended', 'expired') then
    raise exception 'Invalid SchoolFlow Learn entitlement status.';
  end if;

  insert into public.school_learn_entitlements (
    school_id,
    status,
    starts_at,
    expires_at,
    grace_ends_at,
    storage_quota_bytes,
    max_file_size_bytes,
    notes,
    updated_at
  )
  values (
    p_school_id,
    v_status,
    p_starts_at,
    p_expires_at,
    p_grace_ends_at,
    coalesce(p_storage_quota_bytes, 5368709120),
    v_max_file,
    pg_catalog.left(pg_catalog.btrim(coalesce(p_notes, '')), 500),
    pg_catalog.now()
  )
  on conflict (school_id) do update
  set
    status = excluded.status,
    starts_at = excluded.starts_at,
    expires_at = excluded.expires_at,
    grace_ends_at = excluded.grace_ends_at,
    storage_quota_bytes = excluded.storage_quota_bytes,
    max_file_size_bytes = excluded.max_file_size_bytes,
    notes = excluded.notes,
    updated_at = pg_catalog.now()
  returning * into v_ent;

  if v_status in ('active', 'trial') then
    perform public.schoolflow_seed_default_learn_collections(p_school_id);
  end if;

  return v_ent;
end;
$function$;

-- 12. Explicit privilege hardening: zero PUBLIC / anon execute on every function
revoke all on function private.schoolflow_learn_access_allowed(uuid) from public, anon;
grant execute on function private.schoolflow_learn_access_allowed(uuid) to authenticated, service_role;

revoke all on function private.schoolflow_learn_parent_access_allowed(uuid) from public, anon;
grant execute on function private.schoolflow_learn_parent_access_allowed(uuid) to authenticated, service_role;

revoke all on function private.schoolflow_learn_trusted_teacher(uuid) from public, anon;
grant execute on function private.schoolflow_learn_trusted_teacher(uuid) to authenticated, service_role;

revoke all on function private.schoolflow_teacher_assigned_to_class_for_uid(uuid, uuid, uuid) from public, anon;
grant execute on function private.schoolflow_teacher_assigned_to_class_for_uid(uuid, uuid, uuid) to authenticated, service_role;

revoke all on function private.schoolflow_teacher_assigned_to_class(uuid, uuid) from public, anon;
grant execute on function private.schoolflow_teacher_assigned_to_class(uuid, uuid) to authenticated, service_role;

revoke all on function private.schoolflow_uid_has_school_role(uuid, uuid, text[]) from public, anon;
grant execute on function private.schoolflow_uid_has_school_role(uuid, uuid, text[]) to service_role;

revoke all on function private.schoolflow_student_active_class_id(uuid) from public, anon;
grant execute on function private.schoolflow_student_active_class_id(uuid) to authenticated, service_role;

revoke all on function private.schoolflow_parent_linked_class_ids(uuid) from public, anon;
grant execute on function private.schoolflow_parent_linked_class_ids(uuid) to authenticated, service_role;

revoke all on function private.schoolflow_user_is_school_member(uuid) from public, anon;
grant execute on function private.schoolflow_user_is_school_member(uuid) to authenticated, service_role;

revoke all on function private.schoolflow_learn_upload_intent_authorized(text) from public, anon;
grant execute on function private.schoolflow_learn_upload_intent_authorized(text) to authenticated, service_role;

revoke all on function private.schoolflow_sync_learn_storage_usage() from public, anon, authenticated;

revoke all on function public.schoolflow_seed_default_learn_collections(uuid) from public, anon;
grant execute on function public.schoolflow_seed_default_learn_collections(uuid) to authenticated, service_role;

revoke all on function public.schoolflow_reserve_learn_upload_intent(uuid, uuid, uuid, uuid, text, uuid[], text, text, bigint, integer) from public, anon, authenticated;
grant execute on function public.schoolflow_reserve_learn_upload_intent(uuid, uuid, uuid, uuid, text, uuid[], text, text, bigint, integer) to service_role;

revoke all on function public.schoolflow_finalize_learn_upload(uuid, uuid, uuid, text, bigint, text, text, text, text, text, uuid, text, text, text, text, text, text, text[], boolean, boolean, text, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.schoolflow_finalize_learn_upload(uuid, uuid, uuid, text, bigint, text, text, text, text, text, uuid, text, text, text, text, text, text, text[], boolean, boolean, text, uuid, timestamptz) to service_role;

revoke all on function public.schoolflow_release_learn_upload_intent(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.schoolflow_release_learn_upload_intent(uuid, uuid, text) to service_role;

revoke all on function public.schoolflow_review_learn_resource(uuid, text, text) from public, anon;
grant execute on function public.schoolflow_review_learn_resource(uuid, text, text) to authenticated, service_role;

revoke all on function public.schoolflow_update_learn_settings(uuid, boolean, boolean, boolean) from public, anon;
grant execute on function public.schoolflow_update_learn_settings(uuid, boolean, boolean, boolean) to authenticated, service_role;

revoke all on function public.schoolflow_set_learn_entitlement(uuid, text, timestamptz, timestamptz, timestamptz, bigint, bigint, text) from public, anon, authenticated;
grant execute on function public.schoolflow_set_learn_entitlement(uuid, text, timestamptz, timestamptz, timestamptz, bigint, bigint, text) to service_role;

grant select on public.school_learn_entitlements to authenticated;
grant select, insert, update, delete on public.learn_collections to authenticated;
grant select on public.learn_upload_intents to authenticated;
grant select, update, delete on public.learn_resources to authenticated;
grant select, insert, update, delete on public.learn_resource_classes to authenticated;
grant select, insert, update, delete on public.learn_resource_links to authenticated;

commit;

notify pgrst, 'reload schema';
