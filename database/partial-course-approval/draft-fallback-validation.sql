CREATE OR REPLACE FUNCTION public.ges_save_event(p_event_id uuid, p_expected_revision bigint, p_name text, p_date date, p_field_size integer, p_planning_data jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare target public.ges_events;result bigint;allowed text[];plan jsonb;payload jsonb;cid text;s jsonb;c public.ges_courses;doc jsonb;snapshots jsonb='[]';saved_at timestamptz;saved_revision bigint;
begin
 select * into target from public.ges_events where id=p_event_id for update;
 if not found or not public.ges_can_access(target.group_id) then raise exception 'Group access denied' using errcode='42501';end if;
 if target.status<>'draft' then raise exception 'Completed event planning is read-only';end if;
 if target.revision is distinct from p_expected_revision then raise exception 'Event changed on another device. Refresh before saving.' using errcode='PT409';end if;
 payload=p_planning_data;plan=payload->'event';
 if pg_column_size(payload)>1500000 or jsonb_typeof(payload) is distinct from 'object' then raise exception 'Invalid draft';end if;
 if plan is not null then
  if jsonb_typeof(plan)<>'object' then raise exception 'Invalid event plan';end if;
  select ges_private.event_course_ids(id,target.id) into allowed from public.ges_groups where id=target.group_id and enabled and setup_status='active';
  if not public.ges_plan_courses_allowed(plan,allowed) then raise exception 'Choose owner-approved courses before saving';end if;
  if coalesce((plan->>'days')::integer,0) not between 1 and 7 then raise exception 'Choose 1–7 playing days';end if;
  for cid in select distinct plan->>('course'||day) from generate_series(1,(plan->>'days')::integer) day loop
   doc=null;saved_at=null;saved_revision=null;
   select value into s from jsonb_array_elements(coalesce(payload->'courseSnapshots','[]')) where value->>'id'=cid;
   if s is null then select value into s from jsonb_array_elements(coalesce(target.planning_data->'courseSnapshots','[]')) where value->>'id'=cid;end if;
   if s is not null then
    if not exists(select 1 from ges_private.live_events where draft_id=target.id) then perform ges_private.assert_current_course_snapshots(plan,jsonb_build_array(s));end if;
    select data,h.saved_at,h.revision into doc,saved_at,saved_revision from golf_master_private.history h where h.course_id=cid and (case when s->>'revision' is not null then h.revision=(s->>'revision')::bigint else h.saved_at=(s->>'updated_at')::timestamptz end);
    if doc is null then raise exception 'Saved course card could not be verified. Refresh draft course cards from master.';end if;
   else select * into c from public.ges_courses where id=cid;doc=c.details;saved_at=c.updated_at;saved_revision=c.revision;end if;
   if doc is null then raise exception 'Course unavailable';end if;
   snapshots=snapshots||jsonb_build_array(jsonb_build_object('id',cid,'name',doc->>'name','details',doc,'updated_at',saved_at,'revision',saved_revision));
  end loop;
  payload=jsonb_set(payload,'{courseSnapshots}',snapshots);
 end if;
 update public.ges_events set name=trim(p_name),event_date=p_date,field_size=p_field_size,planning_data=payload,revision=revision+1,updated_at=now() where id=p_event_id returning revision into result;
 return result;
end;$function$;
