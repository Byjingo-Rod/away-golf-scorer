create or replace function public.golf_master_catalogue() returns jsonb language plpgsql security definer set search_path='' as $$begin
 if public.ges_verified_account() is not true then raise exception 'Verified sign-in required' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'revision',c.revision,'updated_at',c.updated_at,'details',case when public.ges_can_edit_course(c.id) then c.details else jsonb_build_object('country',coalesce(c.details->>'country','Australia'),'state',c.details->>'state','region',c.details->>'region','available',c.details->>'available' is distinct from 'false') end) order by c.name) from public.ges_courses c where c.details->>'available' is distinct from 'false' or public.ges_can_edit_course(c.id)),'[]');end $$;
CREATE OR REPLACE FUNCTION public.ges_submit_setup(p_group_id uuid, p_expected_revision bigint, p_golfer_count integer, p_course_ids text[], p_additional_courses text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare target public.ges_groups; ids text[];
begin
 if not public.ges_can_setup(p_group_id) then raise exception 'Group access denied' using errcode='42501'; end if;
 select * into target from public.ges_groups where id=p_group_id for update;
 if not found or not target.enabled then raise exception 'Group access suspended' using errcode='42501'; end if;
 if target.setup_revision is distinct from p_expected_revision then raise exception 'Setup changed. Refresh before submitting.' using errcode='PT409'; end if;
 if target.group_name_pending then raise exception 'Preferred Group Name required. Refresh the app and complete setup.';end if;
 if p_golfer_count is null or p_golfer_count not between 1 and 10000 then raise exception 'Enter the number of golfers in your group'; end if;
 select coalesce(array_agg(distinct v order by v),'{}') into ids from unnest(coalesce(p_course_ids,'{}')) v;
 if exists(select 1 from unnest(ids) v where v is null or not exists(select 1 from public.ges_courses c where c.id=v)) then raise exception 'Choose courses from the included list'; end if;
 if exists(select 1 from unnest(ids) v join public.ges_courses c on c.id=v where c.details->>'available'='false' and not (v=any(coalesce(target.requested_course_ids,'{}'::text[])))) then raise exception 'A selected course is no longer available for new requests. Refresh the course list or ask the owner to review it.';end if;
 if cardinality(ids)=0 and trim(coalesce(p_additional_courses,''))='' then raise exception 'Select a course or request another course'; end if;
 update public.ges_groups set golfer_count=p_golfer_count,requested_course_ids=ids,
 additional_courses=trim(coalesce(p_additional_courses,'')),setup_status='pending_review',
 setup_revision=setup_revision+1,submitted_by=auth.uid(),submitted_at=now(),reviewed_by=null,reviewed_at=null where id=p_group_id;
end; $function$

