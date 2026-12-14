create function golf_master_private.event_cards(plan jsonb,snapshots jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare cid text;s jsonb;doc jsonb;cards jsonb='[]';
begin
 for cid in select distinct plan->>('course'||d) from generate_series(1,(plan->>'days')::integer) d loop
  select value into s from jsonb_array_elements(coalesce(snapshots,'[]')) where value->>'id'=cid;
  if s is not null then
   select data into doc from golf_master_private.history h where h.course_id=cid and (case when s->>'revision' is not null then h.revision=(s->>'revision')::bigint else h.saved_at=(s->>'updated_at')::timestamptz end);
   if doc is null then raise exception 'The saved course card could not be verified. Refresh draft course cards from master before publication.';end if;
  else select details into doc from public.ges_courses where id=cid;end if;
  if doc is null then raise exception 'Course is unavailable';end if;
  cards=cards||jsonb_build_array(doc||jsonb_build_object('id',cid,'name',doc->>'name','available',true));
 end loop;return cards;
end $$;
revoke all on function golf_master_private.event_cards(jsonb,jsonb) from public,anon,authenticated;
