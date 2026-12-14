-- One authoritative catalogue. Legacy replication/history remains archived.
begin;
create schema if not exists golf_master_private;
revoke all on schema golf_master_private from public,anon,authenticated;
alter table public.ges_courses add column if not exists revision bigint not null default 1 check(revision>0);
create table golf_master_private.migration_archive(source text not null,record_type text not null,record_id text not null,data jsonb not null,saved_at timestamptz not null default now(),primary key(source,record_type,record_id));
create table golf_master_private.history(course_id text not null,revision bigint not null,data jsonb not null,saved_at timestamptz not null,actor text not null,primary key(course_id,revision));
create table golf_master_private.proposals(id uuid primary key default gen_random_uuid(),course_id text not null references public.ges_courses(id),base_revision bigint not null,incoming jsonb not null,actor text not null,source text not null,status text not null default 'pending' check(status in ('pending','accepted','kept')),created_at timestamptz not null default now(),reviewed_at timestamptz);
create index master_proposal_course on golf_master_private.proposals(course_id);
create index master_pending_proposal on golf_master_private.proposals(status,created_at);
create unique index master_migration_proposal on golf_master_private.proposals(course_id,source,md5(incoming::text)) where source like 'migration:%';
alter table golf_master_private.history enable row level security;
alter table golf_master_private.proposals enable row level security;
alter table golf_master_private.migration_archive enable row level security;
revoke all on all tables in schema golf_master_private from public,anon,authenticated;
insert into golf_master_private.migration_archive(source,record_type,record_id,data) select 'ges','course',id,to_jsonb(c) from public.ges_courses c;
insert into golf_master_private.migration_archive(source,record_type,record_id,data) select 'ges','bridge_review',id::text,to_jsonb(c) from golf_catalogue_private.conflicts c;
insert into golf_master_private.migration_archive(source,record_type,record_id,data) select 'ges','organiser_correction',id::text,to_jsonb(c) from public.golf_course_corrections c;
insert into golf_master_private.history select id,revision,details,updated_at,'migration:ges' from public.ges_courses;

create function golf_master_private.validate(doc jsonb,complete boolean default false) returns void language plpgsql set search_path='' as $$
declare tee text;card jsonb;info jsonb;field text;v text;i integer;seen text[];secondary text[];total integer;
begin
 if jsonb_typeof(doc) is distinct from 'object' or length(btrim(coalesce(doc->>'name',''))) not between 1 and 160 or octet_length(doc::text)>200000 then raise exception 'Enter a course name and valid course details.';end if;
 if doc ? 'teeScorecards' and jsonb_typeof(doc->'teeScorecards') is distinct from 'object' then raise exception 'Invalid tee scorecards';end if;
 if complete and (not doc ? 'teeScorecards' or doc->'teeScorecards'='{}'::jsonb) then raise exception 'Complete at least one tee scorecard';end if;
 for tee,card in select * from jsonb_each(coalesce(doc->'teeScorecards','{}')) loop
  info=doc->'teeDetails'->tee;total=0;seen='{}';secondary='{}';
  foreach field in array array['par','index','metres'] loop
   if jsonb_typeof(card->field) is distinct from 'array' or jsonb_array_length(card->field)<>18 then raise exception 'Each tee card needs 18 % cells',field;end if;
  end loop;
  for i in 0..17 loop
   v=coalesce(card->'par'->>i,'');if v<>'' or complete then if v !~ '^[3-6]$' then raise exception 'Check par on hole %',i+1;end if;total=total+v::integer;end if;
   v=coalesce(card->'index'->>i,'');if v<>'' or complete then
    if v !~ '^([1-9]|1[0-8])(/(19|2[0-9]|3[0-6]))?$' then raise exception 'Check index on hole %',i+1;end if;
    if split_part(v,'/',1)=any(seen) then raise exception 'Duplicate index';end if;seen=array_append(seen,split_part(v,'/',1));
    if position('/' in v)>0 then if split_part(v,'/',2)=any(secondary) then raise exception 'Duplicate secondary index';end if;secondary=array_append(secondary,split_part(v,'/',2));end if;
   end if;
   v=coalesce(card->'metres'->>i,'');if v<>'' or complete then if v !~ '^[0-9]{1,4}$' or v::integer not between 1 and 1000 then raise exception 'Check metres on hole %',i+1;end if;end if;
   if card->>'distanceInputUnit'='yards' then
    v=coalesce(card->'yards'->>i,'');if v<>'' or complete then if v !~ '^[0-9]{1,4}$' or v::integer not between 1 and 1100 or (card->'metres'->>i)::integer is distinct from round(v::numeric*0.9144)::integer then raise exception 'Check yardage conversion on hole %',i+1;end if;end if;
   end if;
  end loop;
  v=coalesce(info->>'slope','');if v<>'' or complete then if v !~ '^[0-9]{2,3}$' or v::integer not between 55 and 155 then raise exception 'Check tee slope';end if;end if;
  v=coalesce(info->>'scratch','');if v<>'' or complete then if v !~ '^[0-9]{2}([.][0-9]+)?$' or v::numeric not between 40 and 100 then raise exception 'Check tee scratch rating';end if;end if;
  if complete and coalesce(info->>'par','')<>total::text then raise exception 'Tee par must equal its hole total';end if;
 end loop;
end $$;
create function golf_master_private.record_change() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' then new.revision=old.revision+1;else new.revision=1;end if;
 new.updated_at=clock_timestamp();return new;
end $$;
create function golf_master_private.record_history() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into golf_master_private.history values(new.id,new.revision,new.details,new.updated_at,coalesce(nullif(current_setting('golf.master_actor',true),''),auth.uid()::text,'maintenance'));
 insert into public.golf_course_locations(country,region) values(coalesce(nullif(new.details->>'country',''),'Australia'),coalesce(new.details->>'region','')) on conflict do nothing;return new;
end $$;
create trigger master_course_revision before insert or update of name,details on public.ges_courses for each row execute function golf_master_private.record_change();
create trigger master_course_history after insert or update of name,details on public.ges_courses for each row execute function golf_master_private.record_history();

create function golf_master_private.write_course(cid text,doc jsonb,expected bigint,actor text,owner boolean,complete boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.ges_courses;proposal uuid;
begin
 if actor is null or actor='' then raise exception 'Verified actor required' using errcode='42501';end if;
 perform golf_master_private.validate(doc,complete);
 perform pg_advisory_xact_lock(hashtextextended('golf-master:'||cid,0));
 select * into c from public.ges_courses where id=cid for update;
 if found then
  if expected is null or expected<>c.revision then raise exception 'This course changed. Reload and review both copies before saving.' using errcode='PT409';end if;
 else
  if not owner or expected is not null then raise exception 'Owner access is required to add a master course' using errcode='42501';end if;
 end if;
 if not owner then
  select p.id into proposal from golf_master_private.proposals p where p.course_id=cid and p.actor=write_course.actor and p.base_revision=expected and p.incoming=doc and p.status='pending' order by p.created_at limit 1;
  if proposal is null then insert into golf_master_private.proposals(course_id,base_revision,incoming,actor,source) values(cid,expected,doc,actor,split_part(actor,':',1)) returning id into proposal;end if;
  return to_jsonb(c)||jsonb_build_object('proposal_id',proposal,'pending_approval',true);
 end if;
 perform set_config('golf.master_actor',actor,true);
 if c.id is null then insert into public.ges_courses(id,name,details) values(cid,btrim(doc->>'name'),doc||jsonb_build_object('masterAcceptedAt',clock_timestamp())) returning * into c;
 else update public.ges_courses set name=btrim(doc->>'name'),details=doc||jsonb_build_object('masterAcceptedAt',clock_timestamp()) where id=cid returning * into c;end if;
 return to_jsonb(c);
end $$;
create function golf_master_private.reviews() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'course_id',c.id,'name',c.name,'incoming',p.incoming,'current',c.details,'revision',c.revision,'base_revision',p.base_revision,'source',p.source,'created_at',p.created_at) order by p.created_at),'[]') from golf_master_private.proposals p join public.ges_courses c on c.id=p.course_id where p.status='pending';
$$;
create function golf_master_private.resolve(pid uuid,accept boolean,expected bigint,actor text) returns void language plpgsql security definer set search_path='' as $$
declare p golf_master_private.proposals;c public.ges_courses;
begin
 select * into p from golf_master_private.proposals where id=pid and status='pending' for update;if not found then raise exception 'Review already completed';end if;
 perform pg_advisory_xact_lock(hashtextextended('golf-master:'||p.course_id,0));
 select * into c from public.ges_courses where id=p.course_id for update;
 if expected is null or c.revision<>expected then raise exception 'The master changed while you were reviewing. Reload both cards.' using errcode='PT409';end if;
 if accept then perform golf_master_private.write_course(c.id,p.incoming,expected,actor,true,false);end if;
 update golf_master_private.proposals set status=case when accept then 'accepted' else 'kept' end,reviewed_at=clock_timestamp() where id=pid;
end $$;
create or replace function ges_private.save_course(p_course_id text,p_expected_updated_at timestamptz,p_name text,p_details jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.ges_courses;
begin
 if auth.uid() is null or not public.ges_can_edit_course(p_course_id) then raise exception 'Approved course editing access required' using errcode='42501';end if;
 select * into c from public.ges_courses where id=p_course_id;
 if c.updated_at is distinct from p_expected_updated_at then raise exception 'This course changed. Reload before saving.' using errcode='PT409';end if;
 return golf_master_private.write_course(c.id,p_details||jsonb_build_object('name',btrim(p_name)),c.revision,'ges:'||auth.uid(),public.ges_is_owner(),true);
end $$;
create or replace function public.golf_catalogue_reviews() returns jsonb language plpgsql security definer set search_path='' as $$begin
 if not public.ges_is_owner() then raise exception 'Owner review access required' using errcode='42501';end if;return golf_master_private.reviews();end $$;
create function public.golf_master_resolve(p_id uuid,p_accept boolean,p_revision bigint) returns void language plpgsql security definer set search_path='' as $$begin
 if not public.ges_is_owner() then raise exception 'Owner review access required' using errcode='42501';end if;perform golf_master_private.resolve(p_id,p_accept,p_revision,'ges:'||auth.uid());end $$;
create or replace function public.golf_resolve_course(p_id uuid,p_accept boolean) returns void language plpgsql set search_path='' as $$begin raise exception 'Refresh the app to review the master course safely';end $$;
create function public.golf_master_catalogue() returns jsonb language plpgsql security definer set search_path='' as $$begin
 if public.ges_verified_account() is not true then raise exception 'Verified sign-in required' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'revision',c.revision,'updated_at',c.updated_at,'details',case when public.ges_can_edit_course(c.id) then c.details else jsonb_build_object('country',coalesce(c.details->>'country','Australia'),'state',c.details->>'state','region',c.details->>'region') end) order by c.name) from public.ges_courses c),'[]');end $$;
-- Server-only gateway: the Edge Function verifies an Away JWT and editor/owner
-- permissions against Away Auth/DB on every call. Client roles cannot invoke it.
create function public.golf_master_away(p_action text,p_args jsonb,p_actor uuid,p_owner boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare cid text=case when p_args->>'id' like 'ges-%' then substr(p_args->>'id',5) else 'away-'||(p_args->>'id') end;result jsonb;
begin
 if auth.role() is distinct from 'service_role' or p_actor is null then raise exception 'Verified gateway required' using errcode='42501';end if;
 if p_action='load' then return jsonb_build_object('courses',(select coalesce(jsonb_agg(to_jsonb(c) order by c.id),'[]') from public.ges_courses c),'locations',(select coalesce(jsonb_agg(to_jsonb(l)),'[]') from public.golf_course_locations l),'authority','ges-master-v1','proposals',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'course_id',p.course_id,'status',p.status)),'[]') from golf_master_private.proposals p where p.actor='away:'||p_actor));
 elsif p_action='get' then select to_jsonb(c) into result from public.ges_courses c where id=cid;return result;
 elsif p_action='save' then return golf_master_private.write_course(cid,p_args->'data',(p_args->>'revision')::bigint,'away:'||p_actor,p_owner,false);
 elsif p_action='history' then return coalesce((select jsonb_agg(jsonb_build_object('revision',h.revision,'data',h.data,'saved_at',h.saved_at) order by h.revision desc) from (select * from golf_master_private.history where course_id=cid order by revision desc limit 20) h),'[]');
 elsif p_action='reviews' then if not p_owner then raise exception 'Owner review access required' using errcode='42501';end if;return golf_master_private.reviews();
 elsif p_action='resolve' then if not p_owner then raise exception 'Owner review access required' using errcode='42501';end if;perform golf_master_private.resolve((p_args->>'review')::uuid,(p_args->>'accept')::boolean,(p_args->>'revision')::bigint,'away:'||p_actor);return 'null';
 elsif p_action='location' then
  if length(trim(coalesce(p_args->>'country',''))) not between 1 and 100 or length(coalesce(p_args->>'region',''))>100 then raise exception 'Invalid location';end if;
  insert into public.golf_course_locations(country,region) values(trim(p_args->>'country'),trim(coalesce(p_args->>'region',''))) on conflict do nothing;return 'null';
 end if;raise exception 'Unknown course action';
end $$;
revoke all on all functions in schema golf_master_private from public,anon,authenticated;
revoke all on function public.golf_master_away(text,jsonb,uuid,boolean) from public,anon,authenticated;
grant execute on function public.golf_master_away(text,jsonb,uuid,boolean) to service_role;
revoke all on function public.golf_master_resolve(uuid,boolean,bigint),public.golf_master_catalogue() from public,anon;
grant execute on function public.golf_master_resolve(uuid,boolean,bigint),public.golf_master_catalogue() to authenticated;
revoke insert,update,delete on public.ges_courses from anon,authenticated;
drop policy ges_course_read on public.ges_courses;
create policy ges_course_read on public.ges_courses for select to authenticated using(public.ges_can_edit_course(id));
-- Stop dual-master replication. Archived tables retain all old alternatives.
drop trigger if exists golf_course_changed on public.ges_courses;
drop trigger if exists golf_course_correction on public.ges_courses;
drop trigger if exists golf_location_changed on public.golf_course_locations;
select cron.unschedule(jobid) from cron.job where jobname='golf-course-catalogue-retry';
revoke execute on function public.golf_receive_course(jsonb,text) from anon,authenticated;
commit;
