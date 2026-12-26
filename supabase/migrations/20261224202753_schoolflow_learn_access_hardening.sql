-- SchoolFlow Learn access hardening: avoid RLS recursion, scope teacher access, and remove anon table grants.
-- This migration is additive and does not modify Standard SchoolFlow billing or Production.

create or replace function private.schoolflow_learn_resource_visible_to_current_user(
  p_resource_id uuid,
  p_school_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.learn_resources r
    where r.id = p_resource_id
      and r.school_id = p_school_id
      and (
        private.schoolflow_has_school_role(p_school_id, array['admin', 'head_teacher'])
        or (
          private.schoolflow_has_school_role(p_school_id, array['teacher'])
          and (
            r.uploaded_by = (select auth.uid())
            or (
              r.approval_status = 'approved'
              and (
                r.audience_scope in ('all_students', 'teachers_only')
                or (
                  r.audience_scope = 'specific_classes'
                  and exists (
                    select 1
                    from public.learn_resource_classes lrc
                    where lrc.resource_id = r.id
                      and lrc.school_id = r.school_id
                      and lrc.class_id in (
                        select c.id
                        from public.classes c
                        where c.school_id = p_school_id
                          and (
                            c.teacher_id = (select auth.uid())
                            or exists (
                              select 1
                              from public.class_subject_assignments csa
                              where csa.school_id = p_school_id
                                and csa.class_id = c.id
                                and csa.teacher_id = (select auth.uid())
                            )
                          )
                      )
                  )
                )
              )
            )
          )
        )
        or (
          private.schoolflow_has_school_role(p_school_id, array['student'])
          and r.approval_status = 'approved'
          and (
            r.audience_scope = 'all_students'
            or (
              r.audience_scope = 'specific_classes'
              and exists (
                select 1
                from public.learn_resource_classes lrc
                where lrc.resource_id = r.id
                  and lrc.school_id = r.school_id
                  and lrc.class_id = private.schoolflow_student_active_class_id(p_school_id)
              )
            )
          )
        )
        or (
          private.schoolflow_learn_parent_access_allowed(p_school_id)
          and r.approval_status = 'approved'
          and r.visible_to_parents = true
          and (
            (
              r.audience_scope = 'all_students'
              and exists (
                select 1
                from public.student_guardians sg
                where sg.guardian_user_id = (select auth.uid())
                  and sg.school_id = p_school_id
              )
            )
            or (
              r.audience_scope = 'specific_classes'
              and exists (
                select 1
                from public.learn_resource_classes lrc
                where lrc.resource_id = r.id
                  and lrc.school_id = r.school_id
                  and lrc.class_id in (
                    select private.schoolflow_parent_linked_class_ids(p_school_id)
                  )
              )
            )
          )
        )
      )
  );
$function$;

revoke all on function private.schoolflow_learn_resource_visible_to_current_user(uuid, uuid) from public, anon;
grant execute on function private.schoolflow_learn_resource_visible_to_current_user(uuid, uuid) to authenticated, service_role;

-- The helper above is SECURITY DEFINER so the link-table policies can safely evaluate
-- resource visibility without circular RLS evaluation between resources and resource links.
drop policy if exists "learn_resources_select_teacher" on public.learn_resources;
create policy "learn_resources_select_teacher"
  on public.learn_resources
  for select
  to authenticated
  using (
    private.schoolflow_has_school_role(school_id, array['teacher'])
    and private.schoolflow_learn_resource_visible_to_current_user(id, school_id)
  );

drop policy if exists "learn_resource_classes_select_visible" on public.learn_resource_classes;
create policy "learn_resource_classes_select_visible"
  on public.learn_resource_classes
  for select
  to authenticated
  using (
    private.schoolflow_learn_resource_visible_to_current_user(resource_id, school_id)
  );

drop policy if exists "learn_resource_links_select_visible" on public.learn_resource_links;
create policy "learn_resource_links_select_visible"
  on public.learn_resource_links
  for select
  to authenticated
  using (
    private.schoolflow_learn_resource_visible_to_current_user(source_resource_id, school_id)
    and private.schoolflow_learn_resource_visible_to_current_user(target_resource_id, school_id)
  );

-- Learn data is only accessed by authenticated users or the trusted server role.
-- Remove inherited/default anonymous grants left by project-wide default privileges.
revoke all privileges on table
  public.learn_collections,
  public.learn_upload_intents,
  public.learn_resources,
  public.learn_resource_classes,
  public.learn_resource_links
from anon, public;

grant select, insert, update, delete on table public.learn_collections to authenticated;
grant select on table public.learn_upload_intents to authenticated;
grant select, update, delete on table public.learn_resources to authenticated;
grant select, insert, update, delete on table public.learn_resource_classes to authenticated;
grant select, insert, update, delete on table public.learn_resource_links to authenticated;
