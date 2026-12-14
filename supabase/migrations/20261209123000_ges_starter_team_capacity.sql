-- Increase the stroke-play limit while retaining each group's approved allowance.
alter table public.ges_events drop constraint ges_events_field_size_check;
alter table public.ges_events add constraint ges_events_field_size_check check (
  field_size between 1 and case when planning_data#>>'{event,eventType}'='matchplay' then 96 else 200 end
);

do $$
declare
  definition text;
  old_limit constant text := 'least(144,greatest(g.golfer_count,';
  new_limit constant text := 'least(200,greatest(g.golfer_count,';
  score_gate constant text := 'if not coalesce(is_owner,false) and not golf_safe_private.scoring_is_open';
begin
  select pg_get_functiondef('ges_private.live_call(text,jsonb)'::regprocedure) into definition;
  if cardinality(string_to_array(definition, old_limit)) <> 3
     or cardinality(string_to_array(definition, score_gate)) <> 2 then
    raise exception 'The current stroke-play publication or scoring rule differs from the expected baseline';
  end if;
  definition=replace(definition,old_limit,new_limit);
  definition=replace(definition,score_gate,
    $rule$if e.event_data->'event'->'starterDraw' ? ('day'||day_no)
      and not exists(select 1 from jsonb_array_elements_text(e.event_data->'event'->'dayFields'->('day'||day_no)) f(id) where f.id=pid)
      then raise exception 'This golfer is not in the checked-in draw for this day' using errcode='42501';end if;
    $rule$||score_gate);
  execute definition;
end $$;

-- Keep a repeated event free of the previous starter's attendance and phone notices.
do $$
declare
  definition text;
  marker constant text := '''starterRegistration'',''manualScorecards''';
begin
  select pg_get_functiondef('public.ges_repeat_event(uuid,bigint,text,date,uuid)'::regprocedure) into definition;
  if cardinality(string_to_array(definition,marker))<>2 then
    raise exception 'The current repeat-event cleanup differs from the expected baseline';
  end if;
  execute replace(definition,marker,'''starterRegistration'',''starterDraw'',''starterTeamNotices'',''manualScorecards''');
end $$;
