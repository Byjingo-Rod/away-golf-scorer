-- Awarded results are authoritative. Apply before deploying the matching client.
-- No existing event is finished or deleted by installing this change.
begin;
create or replace function public.golf_finish_awarded_event(p_event_id uuid,p_snapshot jsonb,p_expected_revision bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare e ges_private.live_events; snapshot jsonb; revisions jsonb;
begin
 if auth.uid() is null or not coalesce(ges_private.live_owner(p_event_id),false) then raise exception 'Organiser access required' using errcode='42501';end if;
 select * into e from ges_private.live_events where id=p_event_id for update;
 if not found then raise exception 'Event unavailable';end if;
 if e.event_data->'event'->'awardedResults'->>'finishedAt' is not null then return e.event_data->'event'->'awardedResults';end if;
 if e.revision is distinct from p_expected_revision then raise exception 'Results changed. Reload before finishing' using errcode='PT409';end if;
 if e.event_data->'event'->'finalResults'->>'cloudAcceptedAt' is null then raise exception 'Final online sign-off required';end if;
 if p_snapshot->>'signoff' is distinct from e.event_data->'event'->'finalResults'->>'confirmedAt'
 or p_snapshot->>'eventId' is distinct from p_event_id::text or p_snapshot->>'version' is distinct from '1'
 or jsonb_typeof(p_snapshot->'rounds') is distinct from 'array' or jsonb_typeof(p_snapshot->'competitions') is distinct from 'array'
 then raise exception 'Invalid awarded results';end if;
 select coalesce(jsonb_object_agg(day::text||':'||scorer_player_id,revision),'{}') into revisions from  (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores) s where event_id=p_event_id;
 if revisions is distinct from e.event_data->'event'->'finalResults'->'acceptedScoreRevisions' then raise exception 'Scorecards changed after sign-off';end if;
 snapshot=p_snapshot||jsonb_build_object('finishedAt',clock_timestamp(),'finishedBy',auth.uid(),'name',e.name,'date',e.event_data->'event'->>'date','groupId',e.group_id);
 update ges_private.live_events set event_data=jsonb_set(event_data,'{event,awardedResults}',snapshot),status='archived',revision=revision+1,updated_at=clock_timestamp() where id=p_event_id;
 update public.ges_events set status='archived',planning_data=jsonb_set(planning_data,'{event,awardedResults}',snapshot),revision=revision+1,updated_at=clock_timestamp() where id=e.draft_id;
 delete from golf_safe_private.conflicts where event_id in (p_event_id,e.draft_id);
 delete from golf_safe_private.corrections where event_id in (p_event_id,e.draft_id);
 delete from ges_private.event_signoffs where event_id=p_event_id;
 return snapshot;
end;$$;
revoke all on function public.golf_finish_awarded_event(uuid,jsonb,bigint) from public,anon;
grant execute on function public.golf_finish_awarded_event(uuid,jsonb,bigint) to authenticated;
-- Independent guards also stop older installed clients and audited correction routes.
create or replace function golf_safe_private.guard_awarded_results() returns trigger language plpgsql security definer set search_path='' as $$
declare eid uuid; stamp text;
begin
 if tg_table_name='live_events' or tg_table_name='away_events' then
  if tg_op='DELETE' then
   if old.event_data->'event'->'awardedResults'->>'finishedAt' is not null then raise exception 'GOLF_FINISHED: Awarded results must be retained' using errcode='42501';end if;return old;
  end if;
  if old.event_data->'event'->'awardedResults'->>'finishedAt' is not null and
    (new.event_data is distinct from old.event_data or new.status is distinct from old.status) then raise exception 'GOLF_FINISHED: Awarded results are final' using errcode='42501';end if;
  return new;
 end if;
 if tg_op='DELETE' then eid=old.event_id;else eid=new.event_id;end if;
 select event_data->'event'->'awardedResults'->>'finishedAt' into stamp from ges_private.live_events where id=eid for update;
 if stamp is not null then raise exception 'GOLF_FINISHED: Awarded results are final' using errcode='42501';end if;
 if tg_op='DELETE' then return old;end if;return new;
end;$$;
revoke all on function golf_safe_private.guard_awarded_results() from public,anon,authenticated;
create trigger golf_awarded_event_guard before update or delete on ges_private.live_events for each row execute function golf_safe_private.guard_awarded_results();
create trigger golf_awarded_score_guard before insert or update or delete on ges_private.live_scores for each row execute function golf_safe_private.guard_awarded_results();
create trigger golf_awarded_trip_score_guard before insert or update or delete on ges_private.live_trip_scores for each row execute function golf_safe_private.guard_awarded_results();
create trigger golf_awarded_conflicts_guard before insert on golf_safe_private.conflicts for each row execute function golf_safe_private.guard_awarded_results();
create trigger golf_awarded_corrections_guard before insert on golf_safe_private.corrections for each row execute function golf_safe_private.guard_awarded_results();
create or replace function public.golf_awarded_history(p_group_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not coalesce(public.ges_can_access(p_group_id),false) then raise exception 'Group organiser access required' using errcode='42501';end if;
 return coalesce((select jsonb_agg(event_data->'event'->'awardedResults' order by event_data->'event'->>'date',id) from ges_private.live_events where group_id=p_group_id and event_data->'event'->'awardedResults'->>'finishedAt' is not null),'[]');
end;$$;
revoke all on function public.golf_awarded_history(uuid) from public,anon;
grant execute on function public.golf_awarded_history(uuid) to authenticated;
-- A repeated event starts fresh and never inherits the old finish marker.
do $block$
declare definition text;
begin
 select pg_get_functiondef(oid) into definition from pg_proc where oid='public.ges_repeat_event(uuid,bigint,text,date,uuid)'::regprocedure;
 definition=replace(definition,'''prizesAwarded'',''finalResults''','''prizesAwarded'',''awardedResults'',''finalResults''');
 execute definition;
end;$block$;
commit;
