do $$
declare v_definition text; v_original text;
begin
 v_definition:=pg_get_functiondef('private.schoolflow_validate_class_result_completeness(uuid,uuid,text,text)'::regprocedure);
 v_original:=v_definition;
 v_definition:=replace(
  v_definition,
  'perform private.schoolflow_sync_result_completion_alerts(p_school_id,p_class_id,trim(p_academic_year),p_term,v_missing);',
  'perform private.schoolflow_sync_result_completion_alerts(p_school_id,p_class_id,trim(p_academic_year),p_term,v_missing); if v_role=''teacher'' then select coalesce(jsonb_agg(item),''[]''::jsonb) into v_missing from jsonb_array_elements(v_missing) item where nullif(item->>''teacher_id'','''')::uuid=v_uid; end if;'
 );
 if v_definition=v_original then raise exception 'Could not apply subject-teacher result visibility filter.'; end if;
 execute v_definition;
end $$;
