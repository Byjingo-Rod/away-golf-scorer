create table ges_matchplay_private.organiser_directory (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.ges_groups(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  phone text not null check (char_length(phone) <= 60),
  email text not null check (char_length(email) <= 254)
);
create index on ges_matchplay_private.organiser_directory(group_id);
alter table ges_matchplay_private.organiser_directory enable row level security;
revoke all on ges_matchplay_private.organiser_directory from public, anon, authenticated;

create function public.ges_matchplay_organiser_directory(
  p_group uuid, p_action text, p_contact uuid default null, p_details jsonb default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare saved ges_matchplay_private.organiser_directory;
begin
  if auth.uid() is null or not exists (
    select 1 from public.ges_groups g
    where g.id=p_group and g.enabled and g.archived_at is null and g.setup_status='active'
      and public.ges_can_access(g.id)
  ) then
    raise exception 'Approved organiser access required.' using errcode='42501';
  end if;

  if p_action='list' then
    return (select coalesce(jsonb_agg(to_jsonb(d)-'group_id' order by d.name,d.id),'[]'::jsonb)
      from ges_matchplay_private.organiser_directory d where d.group_id=p_group);
  elsif p_action='save' then
    if p_contact is null then
      insert into ges_matchplay_private.organiser_directory(group_id,name,phone,email)
      values(p_group,trim(p_details->>'name'),coalesce(trim(p_details->>'phone'),''),
        coalesce(trim(p_details->>'email'),'')) returning * into saved;
    else
      update ges_matchplay_private.organiser_directory
      set name=trim(p_details->>'name'),phone=coalesce(trim(p_details->>'phone'),''),
        email=coalesce(trim(p_details->>'email'),'')
      where id=p_contact and group_id=p_group returning * into saved;
    end if;
  elsif p_action='delete' then
    delete from ges_matchplay_private.organiser_directory
    where id=p_contact and group_id=p_group returning * into saved;
  else
    raise exception 'Unsupported organiser directory action.' using errcode='22023';
  end if;

  if saved.id is null then
    raise exception 'Saved organiser is unavailable in this group.' using errcode='22023';
  end if;
  return to_jsonb(saved)-'group_id';
end $$;
revoke all on function public.ges_matchplay_organiser_directory(uuid,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ges_matchplay_organiser_directory(uuid,text,uuid,jsonb) to authenticated;
