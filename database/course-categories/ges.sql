create or replace function golf_master_private.validate_category(doc jsonb,complete boolean default false) returns void language plpgsql set search_path='' as $$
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

revoke all on function golf_master_private.validate_category(jsonb,boolean) from public,anon,authenticated;
create or replace function golf_master_private.validate(doc jsonb,complete boolean default false) returns void language plpgsql set search_path='' as $$
declare women jsonb:=doc->'womenTeeData'; men_cards boolean; women_cards boolean;
begin
 men_cards:=coalesce(doc->'teeScorecards','{}'::jsonb)<>'{}'::jsonb;
 perform golf_master_private.validate_category(doc,complete and men_cards);
 if women is not null then
  if jsonb_typeof(women) is distinct from 'object' then raise exception 'Invalid Women’s tee data';end if;
  women_cards:=coalesce(women->'teeScorecards','{}'::jsonb)<>'{}'::jsonb;
  if complete and women->>'needsReview'='true' then raise exception 'Check copied Women’s tee data against the official card before saving completed details';end if;
  perform golf_master_private.validate_category(women||jsonb_build_object('name',doc->>'name'),complete and women_cards);
 end if;
 if complete and not men_cards and not coalesce(women_cards,false) then raise exception 'Complete at least one Men’s or Women’s tee scorecard';end if;
end $$;
create or replace function golf_master_private.protect_women_data() returns trigger language plpgsql set search_path='' as $$
begin
 if old.details ? 'womenTeeData' and not new.details ? 'womenTeeData' then raise exception 'This course has Women’s tee data. Refresh the course before saving so both sets are preserved.' using errcode='PT409';end if;
 return new;
end $$;
revoke all on function golf_master_private.protect_women_data() from public,anon,authenticated;
create trigger master_course_preserve_women before update of details on public.ges_courses for each row execute function golf_master_private.protect_women_data();
