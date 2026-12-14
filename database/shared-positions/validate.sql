-- Pure helpers used after each existing organiser authorisation check.
create or replace function golf_safe_private.shared_slot(plan jsonb,pid text) returns text
language sql security invoker set search_path='' immutable as $$
 select coalesce((select key from jsonb_each(coalesce(plan->'sharedPositions','{}')) p where p.key=pid or exists(select 1 from jsonb_each_text(p.value) d where d.value=pid) limit 1),pid);
$$;
create or replace function golf_safe_private.validate_shared_positions(before_plan jsonb,plan jsonb,players jsonb,allowance integer) returns void
language plpgsql security invoker set search_path='' as $$
declare slot text; assignments jsonb; d integer; pid text; count_positions integer;
begin
 if coalesce((before_plan->>'locked')::boolean,false) and coalesce(before_plan->'sharedPositions','{}') is distinct from coalesce(plan->'sharedPositions','{}') then raise exception 'Shared positions are fixed after final publication';end if;
 if jsonb_typeof(coalesce(plan->'sharedPositions','{}')) is distinct from 'object' then raise exception 'Invalid shared positions';end if;
 if coalesce(plan->'sharedPositions','{}')='{}'::jsonb then return;end if;
 if jsonb_typeof(players) is distinct from 'array' then raise exception 'Invalid player roster';end if;
 select count(distinct golf_safe_private.shared_slot(plan,value->>'id')) into count_positions from jsonb_array_elements(players);
 if count_positions<1 or count_positions>allowance then raise exception 'Too many playing positions';end if;
 for slot,assignments in select key,value from jsonb_each(coalesce(plan->'sharedPositions','{}')) loop
  if jsonb_typeof(assignments) is distinct from 'object' or (select count(distinct value) from jsonb_each_text(assignments))<2 or not exists(select 1 from jsonb_each_text(assignments) where value=slot) then raise exception 'Assign both golfers to the shared position';end if;
  if not exists(select 1 from jsonb_array_elements_text(coalesce(plan->'confirmed','[]')) where value=slot) then raise exception 'Shared position must belong to the selected field';end if;
  for d in 1..(plan->>'days')::integer loop
   pid=assignments->>('day'||d);
   if pid is null or not exists(select 1 from jsonb_array_elements(players) where value->>'id'=pid) then raise exception 'Assign a registered event golfer to every shared day';end if;
   if pid<>slot and exists(select 1 from jsonb_array_elements_text(coalesce(plan->'confirmed','[]')) where value=pid) then raise exception 'Shared golfer already has another position';end if;
   if exists(select 1 from jsonb_each(coalesce(plan->'sharedPositions','{}')) p where p.key<>slot and (p.key=pid or exists(select 1 from jsonb_each_text(p.value) where value=pid))) then raise exception 'A golfer cannot share two positions';end if;
  end loop;
 end loop;
 for d in 1..(plan->>'days')::integer loop
  if jsonb_array_length(coalesce(plan->'dayFields'->('day'||d),plan->'confirmed','[]'))>allowance or (select count(distinct value) from jsonb_array_elements_text(coalesce(plan->'dayFields'->('day'||d),plan->'confirmed','[]')))<>jsonb_array_length(coalesce(plan->'dayFields'->('day'||d),plan->'confirmed','[]')) then raise exception 'Invalid daily player count';end if;
  for pid in select value from jsonb_array_elements_text(coalesce(plan->'dayFields'->('day'||d),plan->'confirmed','[]')) loop
   if pid='system-no-partner' then continue;end if;
   if not exists(select 1 from jsonb_array_elements(players) where value->>'id'=pid) then raise exception 'Daily golfer outside published roster';end if;
   slot=golf_safe_private.shared_slot(plan,pid);
   if plan->'sharedPositions' ? slot and plan->'sharedPositions'->slot->>('day'||d) is distinct from pid then raise exception 'Shared golfer assigned to a different day';end if;
  end loop;
 end loop;
end;$$;
revoke all on function golf_safe_private.shared_slot(jsonb,text) from public,anon,authenticated;
revoke all on function golf_safe_private.validate_shared_positions(jsonb,jsonb,jsonb,integer) from public,anon,authenticated;
