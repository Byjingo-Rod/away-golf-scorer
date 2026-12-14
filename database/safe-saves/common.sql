create schema if not exists golf_safe_private;
revoke all on schema golf_safe_private from public,anon,authenticated;
create table if not exists golf_safe_private.conflicts(
 id uuid primary key default gen_random_uuid(),event_id uuid not null,kind text not null check(kind in ('event','score','draft')),
 day integer,player_id text,base_data jsonb,local_data jsonb not null,remote_data jsonb not null,
 original_remote jsonb,remote_revision bigint,actor uuid,created_at timestamptz not null default now(),resolved_at timestamptz,resolved_by uuid,resolution jsonb
);
create index if not exists golf_conflicts_event_open on golf_safe_private.conflicts(event_id,created_at) where resolved_at is null;
alter table golf_safe_private.conflicts enable row level security;
create table if not exists golf_safe_private.corrections(
 id uuid primary key default gen_random_uuid(),event_id uuid not null,day integer,player_id text,actor uuid,
 reason text not null,before_data jsonb,after_data jsonb,created_at timestamptz not null default now()
);
alter table golf_safe_private.corrections enable row level security;
create or replace function golf_safe_private.merge_value(b jsonb,l jsonb,r jsonb,choices jsonb default '[]',path text[] default '{}') returns jsonb
language plpgsql immutable set search_path='' as $$
declare k text; v jsonb; out_data jsonb='{}'; conflicts jsonb='[]'; choice text;i integer;lm jsonb;rm jsonb;bm jsonb;
begin
 if l is not distinct from r then return jsonb_build_object('data',l,'missing',l is null); end if;
 if l is not distinct from b then return jsonb_build_object('data',r,'missing',r is null); end if;
 if r is not distinct from b then return jsonb_build_object('data',l,'missing',l is null); end if;
 if path[array_length(path,1)]='furthestPos' and jsonb_typeof(l)='number' and jsonb_typeof(r)='number' then return jsonb_build_object('data',greatest((l#>>'{}')::numeric,(r#>>'{}')::numeric));end if;
 if path[array_length(path,1)] in ('finalUpdateAt','finalUpdateCloudSentAt','finalisedAt') and jsonb_typeof(l)='string' and jsonb_typeof(r)='string' then return jsonb_build_object('data',greatest(l#>>'{}',r#>>'{}'));end if;
 if jsonb_typeof(l)='array' and jsonb_typeof(r)='array' and jsonb_typeof(b)='array' and path[array_length(path,1)]='emergencyRecoveryLog' then
  lm='[]';rm='[]';for i in 0..jsonb_array_length(b)-1 loop lm=lm||jsonb_build_array(l->i);rm=rm||jsonb_build_array(r->i);end loop;
  if lm=b and rm=b then out_data=r;for i in jsonb_array_length(b)..jsonb_array_length(l)-1 loop if not r @> jsonb_build_array(l->i) then out_data=out_data||jsonb_build_array(l->i);end if;end loop;return jsonb_build_object('data',out_data,'conflicts','[]'::jsonb);end if;
 end if;
 if jsonb_typeof(l)='array' and jsonb_typeof(r)='array' and jsonb_typeof(b)='array' and path[array_length(path,1)] in ('players','courses') then
  select jsonb_object_agg(value->>'id',value) into lm from jsonb_array_elements(l);select jsonb_object_agg(value->>'id',value) into rm from jsonb_array_elements(r);select jsonb_object_agg(value->>'id',value) into bm from jsonb_array_elements(b);
  v=golf_safe_private.merge_value(coalesce(bm,'{}'),coalesce(lm,'{}'),coalesce(rm,'{}'),choices,path);
  select coalesce(jsonb_agg(value order by key),'[]') into out_data from jsonb_each(v->'data');return jsonb_build_object('data',out_data,'conflicts',coalesce(v->'conflicts','[]'));
 end if;
 if jsonb_typeof(l)='array' and jsonb_typeof(r)='array' and jsonb_typeof(b)='array' and path[array_length(path,1)]='groups' and jsonb_array_length(l)=jsonb_array_length(b) and jsonb_array_length(r)=jsonb_array_length(b) then
  out_data='[]';for i in 0..jsonb_array_length(b)-1 loop v=golf_safe_private.merge_value(b->i,l->i,r->i,choices,path||i::text);out_data=out_data||jsonb_build_array(v->'data');conflicts=conflicts||coalesce(v->'conflicts','[]');end loop;return jsonb_build_object('data',out_data,'conflicts',conflicts);
 end if;
 if jsonb_typeof(l)='object' and jsonb_typeof(r)='object' and (b is null or b='null'::jsonb or jsonb_typeof(b)='object') then
  for k in select key from jsonb_object_keys(case when jsonb_typeof(b)='object' then b else '{}'::jsonb end) key union select key from jsonb_object_keys(l) key union select key from jsonb_object_keys(r) key loop
   v=golf_safe_private.merge_value(b->k,l->k,r->k,choices,path||k);
   if not coalesce((v->>'missing')::boolean,false) then out_data=out_data||jsonb_build_object(k,v->'data');end if;
   conflicts=conflicts||coalesce(v->'conflicts','[]');
  end loop;
  return jsonb_build_object('data',out_data,'conflicts',conflicts);
 end if;
 select value->>'choice' into choice from jsonb_array_elements(coalesce(choices,'[]')) where value->'path'=to_jsonb(path) limit 1;
 if choice='local' then return jsonb_build_object('data',l,'missing',l is null);elsif choice='remote' then return jsonb_build_object('data',r,'missing',r is null);end if;
 return jsonb_build_object('data',l,'conflicts',jsonb_build_array(jsonb_build_object('path',path,'base',b,'local',l,'remote',r)));
end;$$;
create or replace function golf_safe_private.validate_score(data jsonb,plan jsonb,pid text,day_no integer,organiser boolean) returns void
language plpgsql set search_path='' as $$
declare h text;rec jsonb;section jsonb;group_ids jsonb;ids text[];pos integer;target text;fourball boolean;v text;
begin
 if day_no not between 1 and coalesce((plan->>'days')::integer,1) or jsonb_typeof(data) is distinct from 'object' or pg_column_size(data)>120000 then raise exception 'Invalid score record' using errcode='22023';end if;
 for group_ids in select value from jsonb_array_elements(coalesce(plan->'groupSetup'->('day'||day_no)->'groups','[]')) loop
  select array_agg(value order by ordinality) into ids from jsonb_array_elements_text(group_ids) with ordinality where value<>'system-no-partner';
  pos=array_position(ids,pid);exit when pos is not null;
 end loop;
 if not organiser and pos is null then raise exception 'Player is not assigned to this day' using errcode='42501';end if;
 if pos is not null then
  fourball=coalesce(plan->'competitions' ? 'fourball',false) and (plan->'competitionDays'->'fourball' is null or plan->'competitionDays'->'fourball' @> to_jsonb(array[day_no]));
  if cardinality(ids)=3 or not fourball then target=ids[(pos%cardinality(ids))+1];
  else target=ids[case when pos%2=1 then pos+1 else pos-1 end];end if;
 end if;
 for h,rec in select * from jsonb_each(data) loop
  if h='_meta' then if jsonb_typeof(rec)<>'object' then raise exception 'Invalid card metadata';end if;continue;end if;
  if h !~ '^([1-9]|1[0-8])$' or jsonb_typeof(rec)<>'object' then raise exception 'Invalid hole key';end if;
  for section in select value from jsonb_each(rec) where key in ('official','self') loop
   if jsonb_typeof(section)<>'object' then raise exception 'Invalid score entry';end if;
   v=section->>'gross';if v is not null and v<>'' and upper(v)<>'P' and v !~ '^([1-9]|[12][0-9]|30)$' then raise exception 'Gross score must be 1–30 or P';end if;
   v=section->>'putts';if v is not null and v<>'' and v !~ '^[0-9]$' then raise exception 'Putts must be 0–9';end if;
   if coalesce(section->>'gross','') ~ '^[0-9]+$' and coalesce(section->>'putts','') ~ '^[0-9]+$' and (section->>'putts')::integer>(section->>'gross')::integer then raise exception 'Putts exceed strokes';end if;
  end loop;
  if not organiser then
   if nullif(rec->'self'->>'playerId','') is not null and rec->'self'->>'playerId'<>pid then raise exception 'Incorrect self player' using errcode='42501';end if;
   if nullif(rec->'official'->>'playerId','') is not null and rec->'official'->>'playerId' is distinct from target then raise exception 'Incorrect assigned marker target' using errcode='42501';end if;
   if coalesce((rec->'official'->>'organiserCorrected')::boolean,false) or coalesce((rec->'official'->>'emergencyRecovered')::boolean,false) then raise exception 'Organiser correction required' using errcode='42501';end if;
  end if;
 end loop;
end;$$;
create or replace function golf_safe_private.closed(plan jsonb,day_no integer,pid text,old_data jsonb) returns boolean
language sql immutable set search_path='' as $$
 select coalesce(plan->>'status' in ('complete','completed','cancelled','archived'),false)
 or nullif(plan->'roundFinalised'->('day'||day_no)->>pid,'') is not null
 or nullif(old_data->'_meta'->>'finalisedAt','') is not null
 or coalesce(plan->'manualScorecards'->('day'||day_no)->>'status'='submitted',false);
$$;
revoke all on all functions in schema golf_safe_private from public,anon,authenticated;

create or replace function golf_safe_private.guard_player(data jsonb,old_data jsonb,plan jsonb,pid text,day_no integer,cards jsonb) returns void
language plpgsql set search_path='' as $$
declare h text;rec jsonb;target text;marker jsonb;putting boolean;ambrose boolean;
begin
 putting=coalesce(plan->'competitions' ? 'teamPutts',false) and (plan->'competitionDays'->'teamPutts' is null or plan->'competitionDays'->'teamPutts' @> to_jsonb(array[day_no]));
 ambrose=coalesce(plan->'competitions' ? 'ambrose',false);
 if coalesce((data->'_meta'->>'emergencyFinalised')::boolean,false) and data->'_meta'->'emergencyFinalised' is distinct from old_data->'_meta'->'emergencyFinalised' then raise exception 'Organiser acceptance required' using errcode='42501';end if;
 for h,rec in select * from jsonb_each(data) where key<>'_meta' loop
  target=rec->'official'->>'playerId';
  if target is not null and rec->'official' is distinct from old_data->h->'official' and golf_safe_private.closed(plan,day_no,target,cards->target) then raise exception 'GOLF_CLOSED: Marked card accepted. Use organiser correction.' using errcode='42501';end if;
 end loop;
 if nullif(data->'_meta'->>'finalisedAt','') is not null then
  for h in select generate_series(1,18)::text loop
   rec=data->h;
   if nullif(rec->'self'->>'gross','') is null then raise exception 'All 18 self scores are required for acceptance';end if;
   if ambrose then
    if nullif(rec->'ambrose'->>'drivePlayerId','') is null then raise exception 'Every Ambrose hole requires a selected drive';end if;
   else
    target=rec->'official'->>'playerId';
    if nullif(rec->'official'->>'gross','') is null or target is null or upper(rec->'official'->>'gross') is distinct from upper(cards->target->h->'self'->>'gross') then raise exception 'Marked card does not agree online yet';end if;
    select value->h->'official' into marker from jsonb_each(cards) where value->h->'official'->>'playerId'=pid limit 1;
    if upper(rec->'self'->>'gross') is distinct from upper(marker->>'gross') then raise exception 'Own card does not agree online yet';end if;
    if putting and (nullif(rec->'self'->>'putts','') is null or nullif(rec->'official'->>'putts','') is null or (rec->'self'->>'putts')::integer is distinct from (marker->>'putts')::integer or (rec->'official'->>'putts')::integer is distinct from (cards->target->h->'self'->>'putts')::integer) then raise exception 'Putts do not agree online yet';end if;
   end if;
  end loop;
 end if;
end;$$;
revoke all on function golf_safe_private.guard_player(jsonb,jsonb,jsonb,text,integer,jsonb) from public,anon,authenticated;
