-- Two foursomes at each of 18 shotgun starting holes.
alter table public.ges_events drop constraint ges_events_field_size_check;
alter table public.ges_events add constraint ges_events_field_size_check check (
  field_size between 1 and case when planning_data#>>'{event,eventType}'='matchplay' then 96 else 144 end
);

do $$
declare
  definition text;
  old_limit constant text := 'least(100,greatest(g.golfer_count,';
  new_limit constant text := 'least(144,greatest(g.golfer_count,';
begin
  select pg_get_functiondef('ges_private.live_call(text,jsonb)'::regprocedure) into definition;
  if cardinality(string_to_array(definition, old_limit)) <> 3 then
    raise exception 'Stroke Play publication capacity check differs from the expected baseline';
  end if;
  execute replace(definition, old_limit, new_limit);
end $$;
