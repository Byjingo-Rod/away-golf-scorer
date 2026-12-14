-- Golf Event Scorer only: explicit ID choice for new submissions and player saves.
begin;
create or replace function ges_private.validate_player_list(p_players jsonb,p_limit integer) returns jsonb
language plpgsql immutable set search_path='' as $$
declare item jsonb; clean jsonb='[]'; first_name text; last_name text; registration text; no_official boolean;
begin
 if p_players is null or jsonb_typeof(p_players)<>'array' then raise exception 'Provide a player list'; end if;
 if p_limit is null or p_limit not between 1 and 10000 or jsonb_array_length(p_players)>p_limit then raise exception 'Player list exceeds the group golfer allowance'; end if;
 for item in select value from jsonb_array_elements(p_players) loop
  if jsonb_typeof(item)<>'object' or jsonb_typeof(item->'firstName') is distinct from 'string' or jsonb_typeof(item->'lastName') is distinct from 'string' or (item ? 'registration' and jsonb_typeof(item->'registration') is distinct from 'string') then raise exception 'Enter player names and Golf IDs as text'; end if;
  if item ? 'noOfficialHandicap' and jsonb_typeof(item->'noOfficialHandicap')<>'boolean' then raise exception 'Invalid official handicap choice'; end if;
  no_official=coalesce((item->>'noOfficialHandicap')::boolean,false);
  first_name=btrim(item->>'firstName');last_name=btrim(item->>'lastName');registration=btrim(coalesce(item->>'registration',''));
  if no_official and registration<>'' then raise exception 'Choose Golf ID or No Official Handicap, not both'; end if;
  if not no_official and registration !~ '^[0-9]+$' then raise exception 'Insert a Golf ID number or choose No Official Handicap'; end if;
  if first_name='' or last_name='' then raise exception 'Enter First Name and Last Name for every player'; end if;
  if length(first_name)>80 or length(last_name)>80 or length(registration)>80 or length(first_name||' '||last_name)>120 then raise exception 'Player name or Golf ID is too long'; end if;
  clean=clean||jsonb_build_array(jsonb_build_object('firstName',first_name,'lastName',last_name,'registration',registration,'noOfficialHandicap',no_official));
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
   if (item->>'noOfficialHandicap')::boolean and btrim(coalesce(existing_player.details->>'registration',''))<>'' then raise exception '% already has a saved Golf ID. Check Player Details before changing handicap status',full_name; end if;
   if not existing_player.active then raise exception '% is in the Inactive Player List. Reactivate them in Player Details first',existing_player.name; end if;
   if registration<>'' and btrim(coalesce(existing_player.details->>'registration',''))='' then
    update public.ges_players set details=details||jsonb_build_object('registration',registration,'noOfficialHandicap',false),revision=revision+1 where id=existing_player.id;
   end if;
   if (item->>'noOfficialHandicap')::boolean and coalesce(existing_player.details->>'noOfficialHandicap','false')<>'true' then update public.ges_players set details=details||jsonb_build_object('noOfficialHandicap',true),revision=revision+1 where id=existing_player.id;end if;
   retained=retained+1;
  else
   insert into public.ges_players(group_id,name,ga,active,details) values(p_group_id,full_name,null,true,item);
   added=added+1;
  end if;
 end loop;
 return jsonb_build_object('added',added,'existing',retained);
end; $$;
revoke all on function ges_private.validate_player_list(jsonb,integer),ges_private.apply_player_list(uuid,jsonb) from public,anon,authenticated;

create or replace function public.ges_save_player_details(p_group_id uuid,p_player_id uuid,p_expected_revision bigint,p_details jsonb,p_ga numeric,p_active boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result public.ges_players; full_name text; field text; address_data jsonb;
begin
 if auth.uid() is null or not public.ges_can_access(p_group_id) or not exists(select 1 from public.ges_groups where id=p_group_id and enabled and setup_status='active') then
  raise exception 'Your organiser access or group activation is required.' using errcode='42501';
 end if;
 if p_player_id is null or p_expected_revision is null or p_active is null or jsonb_typeof(p_details) is distinct from 'object' then raise exception 'Incomplete player details'; end if;
 if length(trim(coalesce(p_details->>'firstName','')))=0 or length(trim(coalesce(p_details->>'lastName','')))=0 then raise exception 'First Name and Last Name are required'; end if;
 foreach field in array array['firstName','lastName','nickname','registration','cellPhone','homeClub','notes'] loop
  if p_details ? field and jsonb_typeof(p_details->field) <> 'string' then raise exception 'Invalid player field'; end if;
  if length(coalesce(p_details->>field,'')) > (case when field='notes' then 10000 when field='homeClub' then 160 else 80 end) then raise exception 'Player field is too long'; end if;
 end loop;
 address_data=coalesce(p_details->'addressDetails','{}');
 if jsonb_typeof(address_data)<>'object' then raise exception 'Invalid address'; end if;
 foreach field in array array['houseNo','streetName','streetType','otherStreetType','suburb','state','postCode','legacyAddress'] loop
  if address_data ? field and jsonb_typeof(address_data->field)<>'string' then raise exception 'Invalid address field'; end if;
  if length(coalesce(address_data->>field,''))>(case when field='legacyAddress' then 1000 else 160 end) then raise exception 'Address field is too long'; end if;
 end loop;
 if coalesce(address_data->>'streetType','') not in ('','Street','Rd','Close','Pde','Hwy','Other') then raise exception 'Choose a street type'; end if;
 if address_data->>'streetType'='Other' and length(trim(coalesce(address_data->>'otherStreetType','')))=0 then raise exception 'Please insert the other street type'; end if;
 if pg_column_size(p_details)>24000 then raise exception 'Player details are too large'; end if;
 perform ges_private.validate_player_list(jsonb_build_array(p_details),1);
 full_name=trim(p_details->>'firstName')||' '||trim(p_details->>'lastName');
 if p_expected_revision=0 then
  insert into public.ges_players(id,group_id,name,ga,active,details) values(p_player_id,p_group_id,full_name,p_ga,p_active,p_details)
   on conflict(id) do nothing returning * into result;
  if result.id is null then
   select * into result from public.ges_players where id=p_player_id and group_id=p_group_id and revision=1 and details=p_details and ga is not distinct from p_ga and active=p_active;
   if result.id is null then raise exception 'Player already exists or changed. Refresh before saving.' using errcode='PT409'; end if;
  end if;
 else
  update public.ges_players set name=full_name,ga=p_ga,active=p_active,details=p_details,revision=revision+1
   where id=p_player_id and group_id=p_group_id and revision=p_expected_revision returning * into result;
  if result.id is null then raise exception 'Player changed on another device. Refresh before saving.' using errcode='PT409'; end if;
 end if;
 return to_jsonb(result);
end; $$;
commit;
