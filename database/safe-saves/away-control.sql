create or replace function golf_safe_private.control(action text,args jsonb,organiser boolean,member boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c golf_safe_private.conflicts;result jsonb;merged jsonb;current_data jsonb;current_revision bigint;eid uuid=(args->>'event_id')::uuid;
begin
 if action='retain' then
  if not organiser and not member then raise exception 'Event connection required' using errcode='42501';end if;
  if args->>'kind' not in ('event','score') or (args->>'kind'='event' and not organiser) or jsonb_typeof(args->'local') is distinct from 'object' or jsonb_typeof(args->'remote') is distinct from 'object' or pg_column_size(args)>4500000 then raise exception 'Invalid retained changes';end if;
  if not organiser and not exists(select 1 from public.away_event_players where event_id=eid and player_id=args->>'player_id' and member_user_id=auth.uid()) then raise exception 'Cannot retain another card' using errcode='42501';end if;
  select * into c from golf_safe_private.conflicts where event_id=eid and kind=args->>'kind' and day is not distinct from (args->>'day')::integer and player_id is not distinct from args->>'player_id' and local_data=args->'local' and remote_data=args->'remote' and resolved_at is null limit 1;
  if not found then insert into golf_safe_private.conflicts(event_id,kind,day,player_id,base_data,local_data,remote_data,original_remote,remote_revision,actor) values(eid,args->>'kind',(args->>'day')::integer,args->>'player_id',args->'base',args->'local',args->'remote',args->'remote',(args->>'revision')::bigint,auth.uid()) returning * into c;end if;
  return jsonb_build_object('id',c.id);
 elsif action='list' then
  if not organiser then raise exception 'Organiser review required' using errcode='42501';end if;
for c in select * from golf_safe_private.conflicts where event_id=eid and resolved_at is null loop
   if c.kind='event' then select event_data,revision into current_data,current_revision from public.away_events where id=eid;
   else select score_data,revision into current_data,current_revision from public.away_round_scores s where event_id=eid and day=c.day and scorer_player_id=c.player_id;current_data=coalesce(current_data,'{}');end if;
   update golf_safe_private.conflicts set remote_data=current_data,remote_revision=current_revision where id=c.id;
  end loop;
  return coalesce((select jsonb_agg(to_jsonb(x)) from (select * from golf_safe_private.conflicts where event_id=eid and resolved_at is null order by created_at) x),'[]');
 elsif action='status' then
  select * into c from golf_safe_private.conflicts where id=(args->>'id')::uuid and event_id=eid;
  if not found then raise exception 'Review not available';end if;
  if not organiser and not exists(select 1 from public.away_event_players where event_id=eid and player_id=c.player_id and member_user_id=auth.uid()) then raise exception 'Player connection required' using errcode='42501';end if;
  if c.resolved_at is null then return jsonb_build_object('resolved',false);end if;
  if c.kind='event' then select event_data,revision into current_data,current_revision from public.away_events where id=eid;else select score_data,revision into current_data,current_revision from public.away_round_scores s where event_id=eid and day=c.day and scorer_player_id=c.player_id;end if;
  return jsonb_build_object('resolved',true,'data',current_data,'revision',current_revision);
 elsif action='resolve' then
  if not organiser then raise exception 'Organiser review required' using errcode='42501';end if;
  select * into c from golf_safe_private.conflicts where id=(args->>'id')::uuid for update;
  if not found or c.resolved_at is not null then raise exception 'Conflict already reviewed';end if;
  if c.kind='event' then select event_data,revision into current_data,current_revision from public.away_events where id=c.event_id for update;else select score_data,revision into current_data,current_revision from public.away_round_scores where event_id=c.event_id and day=c.day and scorer_player_id=c.player_id for update;current_data=coalesce(current_data,'{}');end if;
  if current_revision is distinct from c.remote_revision or current_data is distinct from c.remote_data then raise exception 'Saved card changed again. Refresh comparison before reviewing.' using errcode='PT409';end if;
  merged=golf_safe_private.merge_value(c.base_data,c.local_data,c.remote_data,args->'choices');
  if jsonb_array_length(coalesce(merged->'conflicts','[]'))>0 then raise exception 'Choose a saved value for every conflicting field';end if;
  result=public.golf_safe_away_save(c.kind,c.event_id,c.day,c.player_id,merged->'data',current_revision,c.kind='score','Saved-copy conflict review',null);
  update golf_safe_private.conflicts set resolved_at=now(),resolved_by=auth.uid(),resolution=args->'choices' where id=c.id;
  return jsonb_build_object('event_id',c.event_id,'kind',c.kind,'day',c.day,'player_id',c.player_id,'data',merged->'data','revision',result->'revision');
 end if;
 raise exception 'Unknown review action';
end;$$;
revoke all on function golf_safe_private.control(text,jsonb,boolean,boolean) from public,anon,authenticated;
create or replace function public.golf_safe_control(p_action text,p_args jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare eid uuid=(p_args->>'event_id')::uuid;
begin
 if p_action='resolve' then select event_id into eid from golf_safe_private.conflicts where id=(p_args->>'id')::uuid;end if;
 return golf_safe_private.control(p_action,p_args,coalesce(public.is_away_event_organiser(eid),false),exists(select 1 from public.away_event_players where event_id=eid and member_user_id=auth.uid()));
end;$$;
revoke all on function public.golf_safe_control(text,jsonb) from public,anon;
grant execute on function public.golf_safe_control(text,jsonb) to authenticated;
