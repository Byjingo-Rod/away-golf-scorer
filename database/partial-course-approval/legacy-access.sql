alter table ges_private.course_requests add column legacy_revision bigint;
update ges_private.course_requests r set legacy_revision=c.revision from public.ges_courses c,public.ges_groups g where r.course_id=c.id and r.group_id=g.id and g.setup_status='active';
delete from ges_private.course_confirmations f where exists(select 1 from public.ges_groups g where g.setup_status='active' and f.course_id=any(g.requested_course_ids) and f.confirmed_by=g.reviewed_by and f.confirmed_at=g.reviewed_at);

create or replace function ges_private.sync_course_requests() returns trigger language plpgsql security definer set search_path='' as $$
declare cid text; label text; k text; kept text[]='{}'; found_ids text[];
begin
 foreach cid in array new.requested_course_ids loop
  select name into label from public.ges_courses where id=cid;
  k='course:'||cid;kept=array_append(kept,k);
  insert into ges_private.course_requests(group_id,request_key,requested_name,course_id) values(new.id,k,coalesce(label,cid),cid) on conflict(group_id,request_key) do update set requested_name=excluded.requested_name,course_id=excluded.course_id;
 end loop;
 for label in select btrim(v) from regexp_split_to_table(coalesce(new.additional_courses,''),E'\\r?\\n') v where btrim(v)<>'' loop
  k='name:'||ges_private.course_name_key(label);kept=array_append(kept,k);
  select array_agg(id) into found_ids from public.ges_courses where details->>'available' is distinct from 'false' and ges_private.course_name_key(name)=ges_private.course_name_key(split_part(label,' · ',1));
  cid=case when cardinality(found_ids)=1 then found_ids[1] else null end;
  insert into ges_private.course_requests(group_id,request_key,requested_name,course_id) values(new.id,k,label,cid) on conflict(group_id,request_key) do update set requested_name=excluded.requested_name;
 end loop;
 delete from ges_private.course_requests where group_id=new.id and not(request_key=any(kept));
 return new;
end $$;

create or replace function ges_private.ready_course_ids(p_group uuid) returns text[] language sql stable security definer set search_path='' as $$
 select coalesce(array_agg(distinct c.id),'{}') from ges_private.course_requests r join public.ges_courses c on c.id=r.course_id left join ges_private.course_confirmations f on f.course_id=c.id where (f.revision=c.revision or r.legacy_revision=c.revision) and r.group_id=p_group and c.details->>'available' is distinct from 'false';
$$;

create or replace function public.ges_course_requests(p_group_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not public.ges_can_setup(p_group_id) then raise exception 'Group access denied' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('key',r.request_key,'requested_name',r.requested_name,'course_id',r.course_id,'name',coalesce(c.name,r.requested_name),'revision',c.revision,'confirmed',(coalesce(f.revision=c.revision,false) or coalesce(r.legacy_revision=c.revision,false)) and c.details->>'available' is distinct from 'false') order by coalesce(c.name,r.requested_name)) from (select distinct on(coalesce(course_id,request_key)) * from ges_private.course_requests where group_id=p_group_id order by coalesce(course_id,request_key),request_key) r left join public.ges_courses c on c.id=r.course_id left join ges_private.course_confirmations f on f.course_id=c.id),'[]');
end $$;
