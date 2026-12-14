begin;
do $$
declare eid uuid;tok uuid;n integer;
begin
 select event_id,token into eid,tok from ges_private.live_spectators limit 1;
 if eid is null then raise exception 'No test spectator connection available';end if;
 perform public.ges_spectator_presence(eid,tok,true);
 if (ges_private.live_bundle(eid)->>'spectatorCount')::integer<1 then raise exception 'Active spectator not counted';end if;
 perform public.ges_spectator_presence(eid,tok,true);
 select count(*) into n from ges_private.spectator_presence where event_id=eid and token=tok;
 if n<>1 then raise exception 'Heartbeat duplicated connection';end if;
 update ges_private.spectator_presence set last_seen=now()-interval '31 seconds' where event_id=eid and token=tok;
 if exists(select 1 from ges_private.spectator_presence where event_id=eid and token=tok and last_seen>=now()-interval '30 seconds') then raise exception 'Expired connection counted';end if;
 perform public.ges_spectator_presence(eid,tok,false);
 if exists(select 1 from ges_private.spectator_presence where event_id=eid and token=tok) then raise exception 'Departed connection remains';end if;
 begin
  perform public.ges_spectator_presence(eid,gen_random_uuid(),true);
  raise exception 'Invalid token accepted';
 exception when insufficient_privilege then null;end;
 if has_table_privilege('anon','ges_private.spectator_presence','select') or has_table_privilege('authenticated','ges_private.spectator_presence','update') then raise exception 'Private table exposed';end if;
end $$;
rollback;
