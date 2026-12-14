-- Golf Event Scorer only. Existing requests remain compatible with an empty list.
begin;
alter table public.ges_groups add column requested_players jsonb not null default '[]'
 check(jsonb_typeof(requested_players)='array' and jsonb_array_length(requested_players)<=10000);

create or replace function ges_private.validate_player_list(p_players jsonb,p_limit integer) returns jsonb
language plpgsql immutable set search_path='' as $$
declare item jsonb; clean jsonb='[]'; first_name text; last_name text; registration text;
begin
 if p_players is null or jsonb_typeof(p_players)<>'array' then raise exception 'Provide a player list'; end if;
 if p_limit is null or p_limit not between 1 and 10000 or jsonb_array_length(p_players)>p_limit then raise exception 'Player list exceeds the group golfer allowance'; end if;
 for item in select value from jsonb_array_elements(p_players) loop
  if jsonb_typeof(item)<>'object' or jsonb_typeof(item->'firstName') is distinct from 'string' or jsonb_typeof(item->'lastName') is distinct from 'string' or (item ? 'registration' and jsonb_typeof(item->'registration') is distinct from 'string') then raise exception 'Enter player names and Golf IDs as text'; end if;
  first_name=btrim(item->>'firstName');last_name=btrim(item->>'lastName');registration=btrim(coalesce(item->>'registration',''));
  if first_name='' or last_name='' then raise exception 'Enter First Name and Last Name for every player'; end if;
  if length(first_name)>80 or length(last_name)>80 or length(registration)>80 or length(first_name||' '||last_name)>120 then raise exception 'Player name or Golf ID is too long'; end if;
  clean=clean||jsonb_build_array(jsonb_build_object('firstName',first_name,'lastName',last_name,'registration',registration));
 end loop;
 if exists(select 1 from jsonb_array_elements(clean) p where p->>'registration'<>'' group by lower(regexp_replace(p->>'registration','\s','','g')) having count(*)>1) then raise exception 'A Golf ID appears more than once. Check the player list'; end if;
 if exists(select 1 from jsonb_array_elements(clean) p group by lower(regexp_replace(p->>'firstName'||' '||(p->>'lastName'),'\s+',' ','g')) having count(*)>1 and bool_or(p->>'registration'='')) then raise exception 'Repeated player name: supply different Golf IDs or remove the repeat'; end if;
 return clean;
end; $$;

-- Internal helper: only called after the caller authorises and locks this group.
create or replace function ges_private.apply_player_list(p_group_id uuid,p_players jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare item jsonb; existing_player public.ges_players; matches integer; full_name text; registration text; added integer=0; retained integer=0;
begin
 for item in select value from jsonb_array_elements(p_players) loop
  full_name=item->>'firstName'||' '||(item->>'lastName');registration=item->>'registration';
  -- Prefer registration identity, then the same name with a missing registration.
  select count(*) into matches from public.ges_players p where p.group_id=p_group_id and registration<>'' and lower(regexp_replace(coalesce(p.details->>'registration',''),'\s','','g'))=lower(regexp_replace(registration,'\s','','g'));
  if matches>1 then raise exception 'More than one saved player has Golf ID %. Resolve these in Player Details first',registration; end if;
  if matches=1 then
   select * into existing_player from public.ges_players p where p.group_id=p_group_id and lower(regexp_replace(coalesce(p.details->>'registration',''),'\s','','g'))=lower(regexp_replace(registration,'\s','','g'));
  else
   select count(*) into matches from public.ges_players p where p.group_id=p_group_id and lower(regexp_replace(p.name,'\s+',' ','g'))=lower(regexp_replace(full_name,'\s+',' ','g')) and (registration='' or btrim(coalesce(p.details->>'registration',''))='');
   if matches>1 then raise exception 'More than one saved player is named %. Supply Golf IDs or check Player Details',full_name; end if;
   if matches=1 then select * into existing_player from public.ges_players p where p.group_id=p_group_id and lower(regexp_replace(p.name,'\s+',' ','g'))=lower(regexp_replace(full_name,'\s+',' ','g')) and (registration='' or btrim(coalesce(p.details->>'registration',''))=''); end if;
  end if;
  if matches=1 then
   if not existing_player.active then raise exception '% is in the Inactive Player List. Reactivate them in Player Details first',existing_player.name; end if;
   if registration<>'' and btrim(coalesce(existing_player.details->>'registration',''))='' then
    update public.ges_players set details=details||jsonb_build_object('registration',registration),revision=revision+1 where id=existing_player.id;
   end if;
   retained=retained+1;
  else
   insert into public.ges_players(group_id,name,ga,active,details) values(p_group_id,full_name,null,true,item);
   added=added+1;
  end if;
 end loop;
 return jsonb_build_object('added',added,'existing',retained);
end; $$;
revoke all on function ges_private.validate_player_list(jsonb,integer),ges_private.apply_player_list(uuid,jsonb) from public,anon,authenticated;

create or replace function ges_private.submit_setup_with_players(p_group_id uuid,p_expected_revision bigint,p_golfer_count integer,p_course_ids text[],p_additional_courses text,p_players jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare target public.ges_groups; clean jsonb;
begin
 if auth.uid() is null or not public.ges_can_setup(p_group_id) then raise exception 'Group access denied' using errcode='42501'; end if;
 select * into target from public.ges_groups where id=p_group_id for update;
 if not found or not target.enabled or target.archived_at is not null then raise exception 'Group access suspended' using errcode='42501'; end if;
 clean=ges_private.validate_player_list(p_players,p_golfer_count);
 perform public.ges_submit_setup(p_group_id,p_expected_revision,p_golfer_count,p_course_ids,p_additional_courses);
 update public.ges_groups set requested_players=clean where id=p_group_id;
end; $$;
create or replace function public.ges_submit_setup_with_players(p_group_id uuid,p_expected_revision bigint,p_golfer_count integer,p_course_ids text[],p_additional_courses text,p_players jsonb) returns void
language sql security invoker set search_path='' as $$
 select ges_private.submit_setup_with_players(p_group_id,p_expected_revision,p_golfer_count,p_course_ids,p_additional_courses,p_players);
$$;

create or replace function public.ges_activate_group(p_group_id uuid,p_expected_revision bigint,p_checked_course_ids text[],p_additional_checked boolean) returns void
language plpgsql security definer set search_path='' as $$
declare target public.ges_groups; clean jsonb;
begin
 if auth.uid() is null or not public.ges_is_owner() then raise exception 'Owner approval required' using errcode='42501'; end if;
 select * into target from public.ges_groups where id=p_group_id for update;
 if not found then raise exception 'Group not found'; end if;
 if target.setup_revision is distinct from p_expected_revision then raise exception 'Setup changed. Refresh and review the current request.' using errcode='PT409'; end if;
 if not target.enabled or target.archived_at is not null or target.setup_status<>'pending_review' then raise exception 'An enabled group with a submitted setup is required'; end if;
 if not (target.requested_course_ids <@ coalesce(p_checked_course_ids,'{}')) then raise exception 'Check every requested course before activation'; end if;
 if target.additional_courses<>'' and not coalesce(p_additional_checked,false) then raise exception 'Resolve the additional course request before activation'; end if;
 clean=ges_private.validate_player_list(target.requested_players,target.golfer_count);
 update public.ges_groups set setup_status='active',setup_revision=setup_revision+1,reviewed_by=auth.uid(),reviewed_at=now() where id=p_group_id;
 perform ges_private.apply_player_list(p_group_id,clean);
end; $$;

create or replace function ges_private.import_player_list(p_group_id uuid,p_players jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare target public.ges_groups; clean jsonb;
begin
 if auth.uid() is null or not public.ges_can_access(p_group_id) then raise exception 'Group access denied' using errcode='42501'; end if;
 select * into target from public.ges_groups where id=p_group_id for update;
 if not found or not target.enabled or target.archived_at is not null or target.setup_status<>'active' then raise exception 'An active group is required' using errcode='42501'; end if;
 clean=ges_private.validate_player_list(p_players,target.golfer_count);
 if jsonb_array_length(clean)=0 then raise exception 'Enter at least one player'; end if;
 return ges_private.apply_player_list(p_group_id,clean);
end; $$;
create or replace function public.ges_import_player_list(p_group_id uuid,p_players jsonb) returns jsonb
language sql security invoker set search_path='' as $$select ges_private.import_player_list(p_group_id,p_players);$$;
revoke all on function ges_private.submit_setup_with_players(uuid,bigint,integer,text[],text,jsonb),public.ges_submit_setup_with_players(uuid,bigint,integer,text[],text,jsonb),ges_private.import_player_list(uuid,jsonb),public.ges_import_player_list(uuid,jsonb) from public,anon,authenticated;
grant usage on schema ges_private to authenticated;
grant execute on function ges_private.submit_setup_with_players(uuid,bigint,integer,text[],text,jsonb),public.ges_submit_setup_with_players(uuid,bigint,integer,text[],text,jsonb),ges_private.import_player_list(uuid,jsonb),public.ges_import_player_list(uuid,jsonb) to authenticated;
commit;
