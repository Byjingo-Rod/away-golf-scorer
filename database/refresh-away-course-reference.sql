-- Keep Golf Event Scorer's planning reference aligned with the Away Golf master
-- immediately before an owner links a requested course. Away Golf remains the
-- authoritative course source; this row is the server-side planning mirror used
-- by existing event publication and snapshot functions.
create or replace function public.ges_refresh_away_course_reference(
  p_course_id text,
  p_name text,
  p_details jsonb,
  p_master_revision bigint
) returns bigint
language plpgsql
security definer
set search_path=''
as $function$
declare
  clean_details jsonb;
  saved_revision bigint;
begin
  if auth.uid() is null or not public.ges_is_owner() then
    raise exception 'Owner review required' using errcode='42501';
  end if;
  if p_course_id is null or p_course_id not like 'away-%' then
    raise exception 'Choose an Away Golf master course';
  end if;
  if nullif(btrim(p_name),'') is null or char_length(btrim(p_name)) > 160 then
    raise exception 'Course name is required';
  end if;
  if p_master_revision is null or p_master_revision < 1 then
    raise exception 'Master course revision is required';
  end if;
  if p_details is null or jsonb_typeof(p_details) <> 'object' then
    raise exception 'Master course details are required';
  end if;

  clean_details=(p_details-'id')||jsonb_build_object('name',btrim(p_name));
  insert into public.ges_courses(id,name,details)
  values(p_course_id,btrim(p_name),clean_details)
  on conflict(id) do update
    set name=excluded.name,details=excluded.details
    where public.ges_courses.name is distinct from excluded.name
       or public.ges_courses.details is distinct from excluded.details;

  -- The local revision represents the corresponding Away master revision. This
  -- update does not fire the content revision trigger because only revision is
  -- changed.
  update public.ges_courses
     set revision=p_master_revision
   where id=p_course_id
     and revision is distinct from p_master_revision;
  select revision into saved_revision from public.ges_courses where id=p_course_id;
  return saved_revision;
end
$function$;

revoke all on function public.ges_refresh_away_course_reference(text,text,jsonb,bigint) from public,anon;
grant execute on function public.ges_refresh_away_course_reference(text,text,jsonb,bigint) to authenticated;
