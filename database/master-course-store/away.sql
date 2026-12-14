begin;
create function public.away_course_master_identity() returns jsonb language sql stable security definer set search_path='' as $$select jsonb_build_object('editor',away_course_private.editor_access(),'owner',exists(select 1 from away_course_private.administrators where user_id=auth.uid()));$$;
revoke all on function public.away_course_master_identity() from public,anon;
grant execute on function public.away_course_master_identity() to authenticated;
-- Legacy courses and histories are retained as a read-only migration archive.
revoke insert,update,delete on public.away_master_courses,public.away_master_course_history,public.away_master_course_countries from anon,authenticated;
create or replace function public.save_away_master_course(p_id text,p_data jsonb,p_revision bigint default null) returns jsonb language plpgsql set search_path='' as $$begin raise exception 'Courses now use the shared master store. Refresh Away Golf before saving.' using errcode='55000';end $$;
create or replace function public.add_away_master_course_country(p_name text) returns void language plpgsql set search_path='' as $$begin raise exception 'Refresh Away Golf to use the shared master course store.' using errcode='55000';end $$;
create or replace function public.golf_add_location(p_country text,p_region text default '') returns void language plpgsql set search_path='' as $$begin raise exception 'Refresh Away Golf to use the shared master course store.' using errcode='55000';end $$;
create or replace function public.golf_resolve_course(p_id uuid,p_accept boolean) returns void language plpgsql set search_path='' as $$begin raise exception 'Refresh Away Golf to review the shared master course store.' using errcode='55000';end $$;
drop trigger if exists golf_course_changed on public.away_master_courses;
drop trigger if exists golf_country_changed on public.away_master_course_countries;
drop trigger if exists golf_location_changed on public.golf_course_locations;
select cron.unschedule(jobid) from cron.job where jobname='golf-course-catalogue-retry';
revoke execute on function public.golf_receive_course(jsonb,text) from anon,authenticated;
commit;
