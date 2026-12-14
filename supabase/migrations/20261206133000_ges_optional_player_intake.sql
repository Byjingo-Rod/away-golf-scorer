-- Keep supplied GA and email in roster imports and queue Match Play invitations only once addressed.
begin;
create or replace function ges_private.validate_player_list(p_players jsonb,p_limit integer) returns jsonb
language plpgsql immutable set search_path='' as $$
declare item jsonb; clean jsonb='[]'; first_name text; last_name text; registration text; no_official boolean; ga numeric; email text;
begin
 if p_players is null or jsonb_typeof(p_players)<>'array' then raise exception 'Provide a player list'; end if;
 if p_limit is null or p_limit not between 1 and 10000 or jsonb_array_length(p_players)>p_limit then raise exception 'Player list exceeds the group golfer allowance'; end if;
 for item in select value from jsonb_array_elements(p_players) loop
  if jsonb_typeof(item)<>'object' or jsonb_typeof(item->'firstName') is distinct from 'string' or jsonb_typeof(item->'lastName') is distinct from 'string' or (item ? 'registration' and jsonb_typeof(item->'registration') is distinct from 'string') then raise exception 'Enter player names and Golf IDs as text'; end if;
  if item ? 'noOfficialHandicap' and jsonb_typeof(item->'noOfficialHandicap')<>'boolean' then raise exception 'Invalid official handicap choice'; end if;
  no_official=coalesce((item->>'noOfficialHandicap')::boolean,false);
  first_name=btrim(item->>'firstName');last_name=btrim(item->>'lastName');registration=btrim(coalesce(item->>'registration',''));
  if no_official and registration<>'' then raise exception 'Choose Golf ID or No Official Handicap, not both'; end if;
  if not no_official and registration<>'' and registration !~ '^[0-9]+$' then raise exception 'Insert a Golf ID number or choose No Official Handicap'; end if;
  if first_name='' or last_name='' then raise exception 'Enter First Name and Last Name for every player'; end if;
  if length(first_name)>80 or length(last_name)>80 or length(registration)>80 or length(first_name||' '||last_name)>120 then raise exception 'Player name or Golf ID is too long'; end if;
  if item ? 'gaCategory' and (jsonb_typeof(item->'gaCategory') <> 'string' or item->>'gaCategory' not in ('men','women')) then raise exception 'Sex must be M or F'; end if;
  email=btrim(coalesce(item->>'email',''));
  if email<>'' and (length(email)>254 or email !~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+[.][^[:space:]@,;<>]+$') then
   raise exception 'Check the email address for % %',first_name,last_name;
  end if;
  ga=null;
  if item ? 'ga' and item->'ga'<>'null'::jsonb then
   if jsonb_typeof(item->'ga')<>'number' then raise exception 'Enter a numeric GA handicap'; end if;
   ga=(item->>'ga')::numeric;
   if ga not between -10 and 54 then raise exception 'GA handicap must be between +10 and 54'; end if;
  end if;
  clean=clean||jsonb_build_array(jsonb_build_object('firstName',first_name,'lastName',last_name,'registration',registration,'noOfficialHandicap',no_official)||case when item ? 'gaCategory' then jsonb_build_object('gaCategory',item->>'gaCategory') else '{}'::jsonb end
   ||case when email<>'' then jsonb_build_object('email',email) else '{}'::jsonb end
   ||case when ga is not null then jsonb_build_object('ga',ga) else '{}'::jsonb end);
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
   if item ? 'gaCategory' and existing_player.details->>'gaCategory' is distinct from item->>'gaCategory' then
    update public.ges_players set details=details||jsonb_build_object('gaCategory',item->>'gaCategory'),revision=revision+1 where id=existing_player.id;
   end if;
   update public.ges_players set
    details=details||(item- 'firstName'-'lastName'-'registration'-'noOfficialHandicap'-'ga'),
    ga=coalesce((item->>'ga')::numeric,ga),revision=revision+1
    where id=existing_player.id and
     ((item ? 'email' and details->>'email' is distinct from item->>'email')
       or (item ? 'ga' and ga is distinct from (item->>'ga')::numeric));
   retained=retained+1;
  else
   if (select count(*) from public.ges_players where group_id=p_group_id and active)>=
      (select golfer_count from public.ges_groups where id=p_group_id) then
    raise exception 'The player list would exceed the group golfer allowance';
   end if;
   insert into public.ges_players(group_id,name,ga,active,details)
    values(p_group_id,full_name,(item->>'ga')::numeric,true,item-'ga');
   added=added+1;
  end if;
 end loop;
 return jsonb_build_object('added',added,'existing',retained);
end; $$;
revoke all on function ges_private.validate_player_list(jsonb,integer),ges_private.apply_player_list(uuid,jsonb) from public,anon,authenticated;


create or replace function public.ges_matchplay_email_claim(p_event uuid,p_actor uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e ges_private.live_events; batch_id uuid; started timestamptz; format text; messages jsonb;
begin
  e=ges_matchplay_private.owner_event(p_event,p_actor);
  perform 1 from ges_private.live_events where id=p_event and status<>'archived' for update;
  if not found then raise exception 'This Match Play event has closed.' using errcode='42501'; end if;
  select batch,batch_started_at into batch_id,started from ges_matchplay_private.invitations
    where event_id=p_event and mail_status='sending' limit 1;
  if found and started<now()-interval '23 hours' then
    raise exception 'An earlier send needs verification in the club email account before retrying.' using errcode='PT409';
  end if;
  if batch_id is null then
    batch_id=gen_random_uuid();
    update ges_matchplay_private.invitations set batch=batch_id,batch_started_at=now(),mail_status='sending'
      where event_id=p_event and email<>'' and mail_status in ('ready','failed');
  end if;
  select state#>>'{config,format}' into format from ges_matchplay_private.draws where event_id=p_event limit 1;
  select jsonb_agg(jsonb_build_object('to',email,'name',name,'code',code,'division',division) order by player_id)
    into messages from ges_matchplay_private.invitations where event_id=p_event and batch=batch_id and mail_status='sending';
  if messages is null then return null; end if;
  return jsonb_build_object('batch',batch_id,'title',e.name,'format',format,'messages',messages);
end $$;


create function public.ges_matchplay_player_email(p_event uuid,p_actor uuid,p_player text,p_email text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  perform ges_matchplay_private.owner_event(p_event,p_actor);
  perform 1 from ges_private.live_events where id=p_event and status<>'archived' for update;
  if not found then return false; end if;
  p_email=btrim(p_email);
  if p_email is null or length(p_email)>254 or p_email !~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+[.][^[:space:]@,;<>]+$' then
    raise exception 'Enter a valid email address' using errcode='22023';
  end if;
  if exists(select 1 from ges_matchplay_private.invitations where event_id=p_event and player_id<>p_player and lower(email)=lower(p_email)) then
    raise exception 'This email address belongs to another qualifier' using errcode='22023';
  end if;
  update ges_matchplay_private.invitations set email=p_email
    where event_id=p_event and player_id=p_player and email='' and mail_status='ready';
  return found;
end $$;
revoke all on function public.ges_matchplay_player_email(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.ges_matchplay_player_email(uuid,uuid,text,text) to service_role;
commit;
