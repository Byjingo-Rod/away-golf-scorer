do $$ declare plan jsonb='{"locked":false,"days":2,"fieldSize":2,"confirmed":["a","bill"],"sharedPositions":{"bill":{"day1":"bill","day2":"garry"}},"dayFields":{"day1":["a","bill"],"day2":["a","garry"]}}'; people jsonb='[{"id":"a"},{"id":"bill"},{"id":"garry"}]'; rejected boolean=false; begin
 perform golf_safe_private.validate_shared_positions('{}',plan,people,2);
 if golf_safe_private.shared_slot(plan,'garry')<>'bill' then raise exception 'Shared slot mapping failed';end if;
 begin perform golf_safe_private.validate_shared_positions('{}',jsonb_set(plan,'{dayFields,day2}','["a","bill","garry"]'),people,2);exception when others then rejected=true;end;
 if not rejected then raise exception 'Daily allowance was not enforced';end if;
 rejected=false;begin perform golf_safe_private.validate_shared_positions(plan||'{"locked":true}',jsonb_set(plan,'{sharedPositions,bill,day2}','"bill"'),people,2);exception when others then rejected=true;end;
 if not rejected then raise exception 'Locked assignments were not protected';end if;
end $$;
