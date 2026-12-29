-- SchoolFlow Learn: Pre-Penetration-Test Security Hardening, Document Edit & Atomic PDF Replacement,
-- and Activation of Practical Lessons & Scripture Library Collections.
-- Additive and idempotent: builds on 20261224130000 and 20261224130500 without altering standard billing.

begin;

-- 1. Open system collections Practical Lessons & Scripture Library for authorized school PDF uploads
update public.learn_collections
set
  is_coming_soon = false,
  updated_at = pg_catalog.now()
where is_system = true
  and slug in ('practical-lessons', 'scripture-library')
  and is_coming_soon = true;

-- Update collection seeder so newly provisioned schools receive all 4 core collections ready for uploads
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
      'Science experiments, lab demonstrations, practical worksheets, and structured lab manuals.',
      'practical_videos',
      'lab',
      30,
      true,
      true,
      false,
      auth.uid()
    ),
    (
      p_school_id,
      'scripture-library',
      'Scripture Library',
      'Structured religious studies navigation and school-provided reference texts.',
      'scripture',
      'scroll',
      40,
      true,
      true,
      false,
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

-- 2. Harden private.schoolflow_uid_has_school_role:
--    Check authoritative organization_memberships & school_memberships BEFORE falling back to legacy profiles
--    (prevents revoked school_memberships from retaining access via a stale profiles row).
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
      or (
        not exists (
          select 1
          from public.school_memberships sm_any
          where sm_any.school_id = p_school_id
            and sm_any.user_id = p_user_id
        )
        and exists (
          select 1
          from public.profiles p
          where p.id = p_user_id
            and p.school_id = p_school_id
            and p.role = any(p_roles)
        )
      )
    );
$function$;

-- 3. Add intent_kind and target_resource_id to learn_upload_intents to support atomic PDF replacement
alter table public.learn_upload_intents
  add column if not exists intent_kind text not null default 'create';

alter table public.learn_upload_intents
  add column if not exists target_resource_id uuid;

do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conname = 'learn_upload_intents_intent_kind_check'
      and conrelid = 'public.learn_upload_intents'::regclass
  ) then
    alter table public.learn_upload_intents
      add constraint learn_upload_intents_intent_kind_check
      check (intent_kind in ('create', 'replace'));
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conname = 'learn_upload_intents_target_resource_fk'
      and conrelid = 'public.learn_upload_intents'::regclass
  ) then
    alter table public.learn_upload_intents
      add constraint learn_upload_intents_target_resource_fk
      foreign key (target_resource_id, school_id)
      references public.learn_resources (id, school_id)
      on delete cascade;
  end if;
end $$;

-- 4. Direct-PostgREST tamper-protection trigger on public.learn_resources:
--    Blocks direct client UPDATEs from modifying immutable identity/storage/file/approval columns
--    and guarantees storage_path is strictly confined to {school_id}/.../*.pdf with no '..' traversal.
create or replace function private.schoolflow_guard_learn_resource_mutation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_role text := coalesce(auth.role(), '');
  v_is_leadership boolean := false;
begin
  if new.storage_bucket <> 'schoolflow-learn-files' then
    raise exception 'Invalid storage bucket for SchoolFlow Learn.';
  end if;

  if new.storage_path is null
     or pg_catalog.split_part(new.storage_path, '/', 1) <> new.school_id::text
     or pg_catalog.position('..' in new.storage_path) > 0
     or pg_catalog.position('\' in new.storage_path) > 0
     or pg_catalog.lower(new.storage_path) not like '%.pdf' then
    raise exception 'LEARN_INVALID_PATH: Storage path must remain strictly within the school PDF prefix.';
  end if;

  if tg_op = 'UPDATE' and v_role <> 'service_role' then
    if new.id is distinct from old.id
       or new.school_id is distinct from old.school_id
       or new.storage_bucket is distinct from old.storage_bucket
       or new.storage_path is distinct from old.storage_path
       or new.original_filename is distinct from old.original_filename
       or new.mime_type is distinct from old.mime_type
       or new.file_size_bytes is distinct from old.file_size_bytes
       or new.uploaded_by is distinct from old.uploaded_by then
      raise exception 'Direct modification of immutable document storage or ownership fields is forbidden.';
    end if;

    v_is_leadership := private.schoolflow_has_school_role(old.school_id, array['admin', 'head_teacher']);
    if not v_is_leadership then
      if new.approval_status is distinct from old.approval_status
         and new.approval_status <> 'pending_review' then
        raise exception 'Only school leadership can change document approval status.';
      end if;
      if new.approved_by is distinct from old.approved_by
         or new.approved_at is distinct from old.approved_at
         or new.rejection_reason is distinct from old.rejection_reason then
        raise exception 'Only school leadership can modify review metadata.';
      end if;
      if new.allow_download is distinct from old.allow_download
         and new.allow_download = true then
        raise exception 'Teachers cannot override school download controls directly.';
      end if;
    end if;
  end if;

  return new;
end;
$function$;

drop trigger if exists trg_learn_resources_guard_immutable_fields on public.learn_resources;
create trigger trg_learn_resources_guard_immutable_fields
  before insert or update
  on public.learn_resources
  for each row
  execute function private.schoolflow_guard_learn_resource_mutation();

-- 5. Atomic PDF Replacement Intent Reservation (service_role only):
--    Locks school entitlement, verifies entitlement + role/ownership + 25 MB limit + delta quota,
--    and creates a short-lived upload intent for a fresh versioned object path.
create or replace function public.schoolflow_reserve_learn_replace_intent(
  p_school_id uuid,
  p_target_resource_id uuid,
  p_intent_resource_id uuid,
  p_uploaded_by uuid,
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
  v_target public.learn_resources%rowtype;
  v_intent public.learn_upload_intents%rowtype;
  v_now timestamptz := pg_catalog.now();
  v_effective_max bigint;
  v_committed bigint;
  v_reserved bigint;
  v_is_leadership boolean;
  v_is_teacher boolean;
  v_class_ids uuid[];
  v_ttl integer := greatest(60, least(coalesce(p_ttl_seconds, 900), 1800));
begin
  if auth.role() <> 'service_role' then
    raise exception 'Replacement upload intent reservation requires server authorization.';
  end if;

  if p_school_id is null or p_target_resource_id is null or p_intent_resource_id is null or p_uploaded_by is null then
    raise exception 'Missing required replacement intent identifiers.';
  end if;

  select * into v_ent
  from public.school_learn_entitlements e
  where e.school_id = p_school_id
  for update;

  if not found or not private.schoolflow_learn_access_allowed(p_school_id) then
    raise exception 'LEARN_ENTITLEMENT_REQUIRED: SchoolFlow Learn is not active for this school.';
  end if;

  select * into v_target
  from public.learn_resources r
  where r.id = p_target_resource_id
    and r.school_id = p_school_id
  for update;

  if not found then
    raise exception 'Target learning resource was not found in this school.';
  end if;

  v_is_leadership := private.schoolflow_uid_has_school_role(p_uploaded_by, p_school_id, array['admin', 'head_teacher']);
  v_is_teacher := private.schoolflow_uid_has_school_role(p_uploaded_by, p_school_id, array['teacher']);

  if not v_is_leadership then
    if not (v_is_teacher and v_target.uploaded_by = p_uploaded_by and v_target.approval_status in ('pending_review', 'rejected')) then
      raise exception 'Only school leadership can replace published documents (teachers may only replace their own pending or rejected uploads).';
    end if;
  end if;

  if pg_catalog.split_part(coalesce(p_storage_path, ''), '/', 1) <> p_school_id::text
     or pg_catalog.position('..' in coalesce(p_storage_path, '')) > 0
     or pg_catalog.position('\' in coalesce(p_storage_path, '')) > 0
     or pg_catalog.lower(coalesce(p_storage_path, '')) not like '%.pdf' then
    raise exception 'Invalid PDF replacement storage path for this school.';
  end if;

  v_effective_max := least(v_ent.max_file_size_bytes, 26214400::bigint);
  if p_file_size_bytes is null or p_file_size_bytes <= 0 or p_file_size_bytes > v_effective_max then
    raise exception 'LEARN_INVALID_FILE: PDF size must be between 1 byte and % bytes.', v_effective_max;
  end if;

  -- Expire stale pending intents
  update public.learn_upload_intents
  set status = 'expired'
  where school_id = p_school_id
    and status = 'pending'
    and expires_at <= v_now;

  select coalesce(pg_catalog.sum(r.file_size_bytes), 0)::bigint
    into v_committed
  from public.learn_resources r
  where r.school_id = p_school_id
    and r.approval_status <> 'archived'
    and r.id <> p_target_resource_id;

  select coalesce(pg_catalog.sum(i.reserved_bytes), 0)::bigint
    into v_reserved
  from public.learn_upload_intents i
  where i.school_id = p_school_id
    and i.status = 'pending'
    and i.expires_at > v_now;

  if (v_committed + v_reserved + p_file_size_bytes) > v_ent.storage_quota_bytes then
    raise exception 'LEARN_QUOTA_EXCEEDED: Replacing this PDF would exceed your school''s SchoolFlow Learn storage quota.';
  end if;

  select coalesce(pg_catalog.array_agg(lrc.class_id), '{}'::uuid[])
    into v_class_ids
  from public.learn_resource_classes lrc
  where lrc.resource_id = p_target_resource_id
    and lrc.school_id = p_school_id;

  insert into public.learn_upload_intents (
    school_id,
    resource_id,
    target_resource_id,
    intent_kind,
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
    p_intent_resource_id,
    p_target_resource_id,
    'replace',
    v_target.collection_id,
    p_uploaded_by,
    v_target.audience_scope,
    coalesce(v_class_ids, '{}'::uuid[]),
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

-- 6. Atomic PDF Replacement Finalization (service_role only):
--    Verifies matching pending replace intent, re-checks actual verified size against quota,
--    atomically swaps storage_path/original_filename/file_size_bytes on learn_resources,
--    and returns the updated row plus previous_storage_path for safe cleanup.
create or replace function public.schoolflow_finalize_learn_replace(
  p_school_id uuid,
  p_target_resource_id uuid,
  p_intent_resource_id uuid,
  p_uploaded_by uuid,
  p_storage_path text,
  p_actual_file_size_bytes bigint,
  p_next_approval_status text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_ent public.school_learn_entitlements%rowtype;
  v_intent public.learn_upload_intents%rowtype;
  v_target public.learn_resources%rowtype;
  v_updated public.learn_resources%rowtype;
  v_now timestamptz := pg_catalog.now();
  v_effective_max bigint;
  v_committed bigint;
  v_other_reserved bigint;
  v_old_path text;
  v_status text;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Finalizing a PDF replacement requires server authorization.';
  end if;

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
    and i.resource_id = p_intent_resource_id
    and i.target_resource_id = p_target_resource_id
    and i.intent_kind = 'replace'
    and i.uploaded_by = p_uploaded_by
    and i.storage_path = p_storage_path
    and i.status = 'pending'
  for update;

  if not found then
    raise exception 'LEARN_INTENT_INVALID: No pending replacement authorization found for this file.';
  end if;

  if v_intent.expires_at <= v_now then
    update public.learn_upload_intents set status = 'expired' where id = v_intent.id;
    raise exception 'LEARN_INTENT_EXPIRED: Replacement upload authorization expired before completion.';
  end if;

  select * into v_target
  from public.learn_resources r
  where r.id = p_target_resource_id
    and r.school_id = p_school_id
  for update;

  if not found then
    update public.learn_upload_intents set status = 'cancelled' where id = v_intent.id;
    raise exception 'Target learning resource no longer exists.';
  end if;

  v_effective_max := least(v_ent.max_file_size_bytes, 26214400::bigint);
  if p_actual_file_size_bytes is null or p_actual_file_size_bytes <= 0 or p_actual_file_size_bytes > v_effective_max then
    update public.learn_upload_intents set status = 'cancelled' where id = v_intent.id;
    raise exception 'LEARN_INVALID_FILE: Replacement PDF exceeds maximum allowed size.';
  end if;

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
    and r.approval_status <> 'archived'
    and r.id <> p_target_resource_id;

  select coalesce(pg_catalog.sum(i.reserved_bytes), 0)::bigint
    into v_other_reserved
  from public.learn_upload_intents i
  where i.school_id = p_school_id
    and i.id <> v_intent.id
    and i.status = 'pending'
    and i.expires_at > v_now;

  if (v_committed + v_other_reserved + p_actual_file_size_bytes) > v_ent.storage_quota_bytes then
    update public.learn_upload_intents set status = 'cancelled' where id = v_intent.id;
    raise exception 'LEARN_QUOTA_EXCEEDED: Replacement PDF exceeds your school''s remaining storage quota.';
  end if;

  v_old_path := v_target.storage_path;
  v_status := case
    when p_next_approval_status in ('pending_review', 'approved', 'rejected', 'archived') then p_next_approval_status
    else v_target.approval_status
  end;

  update public.learn_resources
  set
    storage_path = v_intent.storage_path,
    original_filename = v_intent.original_filename,
    mime_type = 'application/pdf',
    file_size_bytes = p_actual_file_size_bytes,
    approval_status = v_status,
    rejection_reason = case when v_status = 'pending_review' then '' else rejection_reason end,
    updated_at = v_now
  where id = p_target_resource_id
    and school_id = p_school_id
  returning * into v_updated;

  update public.learn_upload_intents
  set status = 'finalized',
      finalized_at = v_now
  where id = v_intent.id;

  return pg_catalog.jsonb_build_object(
    'resource', pg_catalog.to_jsonb(v_updated),
    'previous_storage_path', v_old_path
  );
end;
$function$;

-- 7. Explicit privilege locks: zero PUBLIC / anon execute on all new/updated functions
revoke all on function private.schoolflow_guard_learn_resource_mutation() from public, anon, authenticated;

revoke all on function private.schoolflow_uid_has_school_role(uuid, uuid, text[]) from public, anon;
grant execute on function private.schoolflow_uid_has_school_role(uuid, uuid, text[]) to service_role;

revoke all on function public.schoolflow_seed_default_learn_collections(uuid) from public, anon;
grant execute on function public.schoolflow_seed_default_learn_collections(uuid) to authenticated, service_role;

revoke all on function public.schoolflow_reserve_learn_replace_intent(uuid, uuid, uuid, uuid, text, text, bigint, integer) from public, anon, authenticated;
grant execute on function public.schoolflow_reserve_learn_replace_intent(uuid, uuid, uuid, uuid, text, text, bigint, integer) to service_role;

revoke all on function public.schoolflow_finalize_learn_replace(uuid, uuid, uuid, uuid, text, bigint, text) from public, anon, authenticated;
grant execute on function public.schoolflow_finalize_learn_replace(uuid, uuid, uuid, uuid, text, bigint, text) to service_role;

-- Defense-in-depth: remove any residual PUBLIC / anon table privileges on Learn tables
revoke all on public.school_learn_entitlements from public, anon;
revoke all on public.learn_collections from public, anon;
revoke all on public.learn_upload_intents from public, anon;
revoke all on public.learn_resources from public, anon;
revoke all on public.learn_resource_classes from public, anon;
revoke all on public.learn_resource_links from public, anon;

commit;

notify pgrst, 'reload schema';
