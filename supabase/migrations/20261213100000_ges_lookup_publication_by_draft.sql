create function public.ges_publication_for_draft(p_group uuid, p_draft uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'id', e.id, 'draft_id', e.draft_id, 'name', e.name,
    'join_code', e.join_code, 'status', e.status, 'updated_at', e.updated_at
  )
  from ges_private.live_events e
  where e.group_id=p_group and e.draft_id=p_draft
    and ges_private.live_owner(e.id);
$$;

revoke all on function public.ges_publication_for_draft(uuid,uuid) from public,anon,authenticated;
grant execute on function public.ges_publication_for_draft(uuid,uuid) to authenticated;
