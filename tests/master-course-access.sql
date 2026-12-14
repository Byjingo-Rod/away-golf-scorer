begin;
select set_config('golf.test_total',(select count(*)::text from public.ges_courses),true);
select set_config('golf.test_user',o.user_id::text,true),set_config('golf.test_group',g.id::text,true) from public.ges_organisers o join public.ges_groups g on g.id=o.group_id where o.enabled and g.enabled and g.setup_status='active' and not exists(select 1 from public.ges_owners w where w.user_id=o.user_id) limit 1;
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('golf.test_user'),true);
do $$declare catalogue jsonb;n integer;stamp timestamptz;doc jsonb;result jsonb;cid text;begin
 catalogue=public.golf_master_catalogue();
 if jsonb_array_length(catalogue)<>current_setting('golf.test_total')::integer then raise exception 'Catalogue name search incomplete';end if;
 select count(*) into n from public.ges_courses;
 if n<>(select cardinality(requested_course_ids) from public.ges_groups where id=current_setting('golf.test_group')::uuid) then raise exception 'Organiser can access % cards, expected approved list only',n;end if;
 if exists(select 1 from jsonb_array_elements(catalogue) row where row->>'id'<>all((select requested_course_ids from public.ges_groups where id=current_setting('golf.test_group')::uuid)) and row->'details' ? 'teeScorecards') then raise exception 'Unapproved card details exposed';end if;
 select id into cid from public.ges_courses where name='Ba Na Hills GC' limit 1;
 select updated_at,details into stamp,doc from public.ges_courses where id=cid;
 result=public.ges_save_course(cid,stamp,doc->>'name',doc||'{"notes":"rollback-only organiser proposal test"}');
 if (result->>'pending_approval')::boolean is not true then raise exception 'Organiser overwrote master';end if;
 if (select details from public.ges_courses where id=cid) is distinct from doc then raise exception 'Proposal modified master';end if;
 begin perform public.golf_master_resolve((result->>'proposal_id')::uuid,true,(result->>'revision')::bigint);raise exception 'Organiser approved own correction';exception when insufficient_privilege then null;end;
end $$;
reset role;

do $$declare c public.ges_courses;before_revision bigint;result jsonb;pid uuid;before_doc jsonb;begin
 select * into c from public.ges_courses where name='Ba Na Hills GC';before_revision=c.revision;before_doc=c.details;
 perform golf_master_private.validate(c.details,true);
 result=golf_master_private.write_course(c.id,c.details,c.revision,'test:owner',true,true);
 if (result->>'revision')::bigint<>before_revision+1 then raise exception 'Revision did not advance';end if;
 begin perform golf_master_private.write_course(c.id,c.details,before_revision,'test:stale',true,true);raise exception 'Stale save accepted';exception when serialization_failure then null;end;
 select * into c from public.ges_courses where id=c.id;
 result=golf_master_private.write_course(c.id,c.details||'{"notes":"test proposed correction"}',c.revision,'test:organiser',false,true);
 if (result->>'pending_approval')::boolean is not true then raise exception 'Organiser did not create proposal';end if;
 if (select details from public.ges_courses where id=c.id) is distinct from before_doc||jsonb_build_object('masterAcceptedAt',result->'details'->'masterAcceptedAt') then raise exception 'Proposal changed master';end if;
 pid=(result->>'proposal_id')::uuid;
 begin perform golf_master_private.resolve(pid,true,c.revision-1,'test:owner');raise exception 'Stale review accepted';exception when serialization_failure then null;end;
 perform golf_master_private.resolve(pid,true,c.revision,'test:owner');
 if (select details->>'notes' from public.ges_courses where id=c.id)<>'test proposed correction' then raise exception 'Approved proposal did not apply';end if;
 begin perform golf_master_private.validate(jsonb_set(c.details,'{teeScorecards,middle,par,0}','3.5'),true);raise exception 'Fractional par accepted';exception when raise_exception then if sqlerrm='Fractional par accepted' then raise;end if;end;
end $$;

do $$declare c public.ges_courses;s jsonb;before_doc jsonb;cards jsonb;begin
 select * into c from public.ges_courses where name='Ba Na Hills GC';
 before_doc=c.details;s=jsonb_build_array(to_jsonb(c));
 perform golf_master_private.write_course(c.id,c.details||'{"notes":"changed master after draft"}',c.revision,'test:owner',true,true);
 cards=golf_master_private.event_cards(jsonb_build_object('days',1,'course1',c.id),s);
 if cards->0->>'notes' is distinct from before_doc->>'notes' then raise exception 'Draft snapshot changed with master';end if;
 if has_function_privilege('authenticated','public.golf_master_away(text,jsonb,uuid,boolean)','execute') or has_table_privilege('authenticated','public.ges_courses','update') then raise exception 'Client bypass available';end if;
end $$;
set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
do $$declare data jsonb;begin data=public.golf_master_away('load','{}','00000000-0000-4000-8000-000000000001',true);if jsonb_array_length(data->'courses')<>current_setting('golf.test_total')::integer then raise exception 'Privileged catalogue read failed';end if;end $$;
reset role;
select 'Passed: restricted organiser cards, name-only discovery, approval queue, stale save/review rejection, history and immutable draft publication' as result;
rollback;
