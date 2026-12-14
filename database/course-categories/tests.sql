begin;
do $$
declare d jsonb; w jsonb; cid text:='synthetic-category-'||gen_random_uuid()::text;
begin
 d:=jsonb_build_object('name','Synthetic category validation','teeDetails',jsonb_build_object('middle',jsonb_build_object('slope',113,'scratch',72,'par',72)), 'teeScorecards',jsonb_build_object('middle',jsonb_build_object('par',(select jsonb_agg(4) from generate_series(1,18)),'index',(select jsonb_agg(n) from generate_series(1,18) n),'metres',(select jsonb_agg(350) from generate_series(1,18)))));
 perform golf_master_private.validate(d,true);
 w:=d||jsonb_build_object('womenTeeData',d-'name');perform golf_master_private.validate(w,true);
 perform golf_master_private.validate((w-'teeScorecards')||jsonb_build_object('teeScorecards','{}'::jsonb),true);
 begin perform golf_master_private.validate(jsonb_set(w,'{womenTeeData,needsReview}','true'),true);raise exception 'FAIL unchecked copy accepted';exception when others then if sqlerrm='FAIL unchecked copy accepted' then raise;end if;end;
 begin perform golf_master_private.validate(jsonb_set(w,'{womenTeeData,teeScorecards,middle,index,0}','"invalid"'),true);raise exception 'FAIL invalid women index accepted';exception when others then if sqlerrm='FAIL invalid women index accepted' then raise;end if;end;
 insert into public.ges_courses(id,name,details) values(cid,'Synthetic category validation',w);
 begin update public.ges_courses set details=d where id=cid;raise exception 'FAIL Women data omission accepted';exception when serialization_failure then null;end;
end $$;
rollback;
