-- User-authorised follow-up: named application conflict handlers only.
-- HTTP 409 must reach the app; SQLSTATE 40001 is reserved for real database
-- serialization failures and triggers unbounded retries in PostgREST 14.
-- Replacing only ERRCODE preserves guards, ownership, ACLs and search_path.
DO $repair$
DECLARE signature text; function_id regprocedure; original text; repaired text;
BEGIN
 FOREACH signature IN ARRAY ARRAY[
  'away_course_private.write_master_course(text,jsonb,bigint,text,boolean,text)',
  'ges_private.ges_review_requested_course(uuid,text,text,boolean,bigint,bigint)',
  'ges_private.live_call(text,jsonb)',
  'ges_private.manage_record(text,uuid,text,bigint,text)',
  'ges_private.prepare_ready_invitation(uuid,uuid,text,text,boolean,text,integer,jsonb)',
  'ges_private.project_master_courses(jsonb)',
  'ges_private.replace_player_list(uuid,jsonb,jsonb)',
  'ges_private.save_course(text,timestamp with time zone,text,jsonb)',
  'ges_private.submit_named_setup(uuid,bigint,text,integer,text[],text,jsonb)',
  'golf_master_private.protect_women_data()',
  'golf_safe_private.control(text,jsonb,boolean,boolean)',
  'golf_safe_private.protect_layout()',
  'golf_safe_private.protect_layout_score()',
  'golf_safe_private.validate_score(jsonb,jsonb,text,integer,boolean)',
  'public.ges_activate_group(uuid,bigint,text[],boolean)',
  'public.ges_customer_control(text,jsonb)',
  'public.ges_refresh_away_course_reference(text,text,jsonb,bigint)',
  'public.ges_rename_group(uuid,text,bigint)',
  'public.ges_repeat_event(uuid,bigint,text,date,uuid)',
  'public.ges_retention_control(text,jsonb)',
  'public.ges_save_event(uuid,bigint,text,date,integer,jsonb)',
  'public.ges_save_player(uuid,text,numeric,uuid,bigint,boolean)',
  'public.ges_save_player_details(uuid,uuid,bigint,jsonb,numeric,boolean)',
  'public.ges_set_master_course_confirmation(text,bigint,boolean)',
  'public.ges_submit_setup(uuid,bigint,integer,text[],text)',
  'public.golf_annual_season(uuid,integer,text,bigint,jsonb)',
  'public.golf_finish_awarded_event(uuid,jsonb,bigint)',
  'public.golf_safe_away_save(text,uuid,integer,text,jsonb,bigint,boolean,text,text)'
 ] LOOP
  function_id=to_regprocedure(signature);
  IF function_id IS NULL THEN CONTINUE; END IF;
  original=pg_get_functiondef(function_id);
  repaired=regexp_replace(original, '(errcode\s*=\s*)''40001''', '\1''PT409''', 'gi');
  IF repaired IS DISTINCT FROM original THEN EXECUTE repaired; END IF;
 END LOOP;
END $repair$;

