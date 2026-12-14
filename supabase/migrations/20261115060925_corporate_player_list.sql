-- Replace an organiser's active roster atomically, preserving player IDs,
-- contacts, handicaps and all prior event references. No rows are deleted.
begin;
create or replace function ges_private.replace_player_list(p_group_id uuid,p_players jsonb,p_expected jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare target public.ges_groups; clean jsonb; snapshot jsonb; item jsonb; matches integer; match_id uuid; full_name text; registration text; result jsonb; previous_count integer;
begin
 if auth.uid() is null or not public.ges_can_access(p_group_id) then raise exception 'Group access denied' using errcode='42501'; end if;
 select * into target from public.ges_groups where id=p_group_id for update;
 if not found or not target.enabled or target.archived_at is not null or target.setup_status<>'active' then raise exception 'An active group is required' using errcode='42501'; end if;
 if jsonb_typeof(p_expected) is distinct from 'array' or pg_column_size(p_expected)>2000000 then raise exception 'Refresh the player list before saving'; end if;
 perform id from public.ges_players where group_id=p_group_id order by id for update;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'revision',revision,'active',active) order by id),'[]'::jsonb),count(*) filter(where active) into snapshot,previous_count from public.ges_players where group_id=p_group_id;
 if snapshot<>p_expected then raise exception 'Group players changed on another device. Your new list is retained; refresh the saved-player check before retrying.' using errcode='40001'; end if;
 clean=ges_private.validate_player_list(p_players,target.golfer_count);
 if jsonb_array_length(clean)=0 then raise exception 'Enter the new player list before saving'; end if;
 update public.ges_players set active=false,revision=revision+1 where group_id=p_group_id and active;
 -- Reactivate returning players by Golf ID, with the existing no-ID name rule.
 -- A different Golf ID remains a different player even when names match.
 for item in select value from jsonb_array_elements(clean) loop
  full_name=item->>'firstName'||' '||(item->>'lastName');registration=item->>'registration';match_id=null;
  select count(*),min(id::text)::uuid into matches,match_id from public.ges_players p where p.group_id=p_group_id and registration<>'' and lower(regexp_replace(coalesce(p.details->>'registration',''),'\s','','g'))=lower(regexp_replace(registration,'\s','','g'));
  if matches=0 then
   select count(*),min(id::text)::uuid into matches,match_id from public.ges_players p where p.group_id=p_group_id and lower(regexp_replace(p.name,'\s+',' ','g'))=lower(regexp_replace(full_name,'\s+',' ','g')) and (registration='' or btrim(coalesce(p.details->>'registration',''))='');
  end if;
  if matches>1 then raise exception '% matches multiple saved players. Check Golf IDs before saving the new list.',full_name; end if;
  if matches=1 and registration<>'' and exists(select 1 from public.ges_players where id=match_id and lower(regexp_replace(name,'\s+',' ','g'))<>lower(regexp_replace(full_name,'\s+',' ','g'))) then raise exception 'Golf ID % is already saved under a different name. Check the name or Golf ID before saving.',registration; end if;
  if matches=1 then update public.ges_players set active=true,revision=revision+1 where id=match_id and not active; end if;
 end loop;
 result=ges_private.apply_player_list(p_group_id,clean);
 return result||jsonb_build_object('active',jsonb_array_length(clean),'previousActive',previous_count);
end; $$;
create or replace function public.ges_replace_player_list(p_group_id uuid,p_players jsonb,p_expected jsonb) returns jsonb
language sql security invoker set search_path='' as $$select ges_private.replace_player_list(p_group_id,p_players,p_expected);$$;
revoke all on function ges_private.replace_player_list(uuid,jsonb,jsonb),public.ges_replace_player_list(uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function ges_private.replace_player_list(uuid,jsonb,jsonb),public.ges_replace_player_list(uuid,jsonb,jsonb) to authenticated;
commit;
