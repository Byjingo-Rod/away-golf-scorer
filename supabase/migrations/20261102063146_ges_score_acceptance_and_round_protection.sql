-- Stage 2: accepted score rows, trusted published methods, Ambrose and scored-day settings.
-- Customer/group/token permissions and course authority remain in the GES adapter.

create or replace function golf_safe_private.round_identity(p jsonb,d integer) returns jsonb language sql immutable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'actual',coalesce(p->'sharedPositions'->golf_safe_private.shared_slot(p,id)->>('day'||d),id),
 'category',p->'gaCategories'->coalesce(p->'sharedPositions'->golf_safe_private.shared_slot(p,id)->>('day'||d),id),
 'substitution',(select value from jsonb_array_elements(coalesce(p->'playerSubstitutions'->id,'[]')) where (value->>'fromDay')::integer<=d order by (value->>'fromDay')::integer desc limit 1)) order by id),'[]')
 from jsonb_array_elements_text(coalesce(p->'dayFields'->('day'||d),p->'confirmed','[]')) as t(id);
$$;

CREATE OR REPLACE FUNCTION golf_safe_private.competition_on(plan jsonb, cid text, day_no integer)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 select coalesce(plan->'competitions' ? cid,false) and (
   (cid='capTeams') or
   (cid='scratch' and plan->>'scratchFormat' in ('aggregate','bestAggregate')) or
   (cid='par3' and coalesce(plan->>'par3Mode',case when plan->>'par3Format'='aggregate' then 'overallPairs' else 'dailyPairs' end) in ('overallPlayers','overallPairs')) or
   coalesce(plan->'competitionDays'->cid,case when cid='yellowBall' then plan->'yellowBallDays' end) is null or
   coalesce(plan->'competitionDays'->cid,case when cid='yellowBall' then plan->'yellowBallDays' end) @> to_jsonb(array[day_no])
 );
$function$
;

CREATE OR REPLACE FUNCTION golf_safe_private.gross_agree(plan jsonb, pid text, day_no integer, hole integer, a text, b text)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare c jsonb;card jsonb;category text='men';tee text;actual_id text;idx text;primary_idx integer;hcp integer;par integer;shots integer=0;extra integer;ap integer;bp integer;
begin
 if nullif(a,'') is null or nullif(b,'') is null then return false;end if;
 if upper(a)=upper(b) then return true;end if;
 if exists(select 1 from unnest(array['stroke','scratch','eclectic']) x where golf_safe_private.competition_on(plan,x,day_no)) then return false;end if;
 if not exists(select 1 from unnest(array['single','combined','fourball','best3of4','par3','yellowBall','capTeams']) x where golf_safe_private.competition_on(plan,x,day_no)) then return false;end if;
 actual_id=coalesce(plan->'sharedPositions'->golf_safe_private.shared_slot(plan,pid)->>('day'||day_no),pid);
 if coalesce(plan->>'courseCategoryVersion','') not in ('','0','false') and plan->'gaCategories'->>actual_id='women' then category='women';end if;
 tee=coalesce(nullif(plan->'teeSelectionByCategory'->('day'||day_no)->>category,''),nullif(plan->'teeSelection'->>('day'||day_no),''),'middle');
 select value into c from jsonb_array_elements(coalesce(plan->'_scoreAcceptanceCourses','[]')) where value->>'id'=plan->>('course'||day_no) limit 1;
 if category='women' then c=c->'womenTeeData';end if;
 card=c->'teeScorecards'->tee;
 if card is null then
   select value into card from jsonb_array_elements(coalesce(c->'versions','[]')) where value->>'id'=c->>'activeVersionId' limit 1;
   card=coalesce(card,c->'versions'->0);
 end if;
 par=nullif(card->'par'->>(hole-1),'')::integer;
 idx=btrim(coalesce(card->'index'->>(hole-1),''));
 hcp=coalesce(nullif(plan->'teeHandicaps'->('day'||day_no)->tee->>pid,'')::integer,nullif(plan->'dailyHandicaps'->('day'||day_no)->>pid,'')::integer);
 if par is null or par not between 3 and 6 or idx='' or hcp is null then return false;end if;
 if split_part(idx,'/',1) !~ '^[0-9]+$' then return false;end if;
 primary_idx=split_part(idx,'/',1)::integer;
 if hcp<0 then
   shots=-(abs(hcp)/18)-case when primary_idx>18-(abs(hcp)%18) then 1 else 0 end;
 elsif hcp>0 and position('/' in idx)>0 then
   select count(*) into shots from unnest(string_to_array(idx,'/')) x where btrim(x) ~ '^[0-9]+$' and btrim(x)::integer>0 and btrim(x)::integer<=hcp;
   if hcp>36 and primary_idx between 1 and 18 and not (plan->'finalResults'->>'confirmedAt' is not null and coalesce(plan->'finalResults'->>'scoringRulesVersion','')<>'2') then
     extra=hcp-36;shots=shots+(extra/18)+case when primary_idx<=extra%18 then 1 else 0 end;
   end if;
 elsif hcp>0 then shots=hcp/18+case when primary_idx<=hcp%18 then 1 else 0 end;
 end if;
 if upper(a)<>'P' and a !~ '^([1-9]|[12][0-9]|30)$' then return false;end if;
 if upper(b)<>'P' and b !~ '^([1-9]|[12][0-9]|30)$' then return false;end if;
 ap=case when upper(a)='P' then 0 else greatest(0,2+par+shots-a::integer) end;
 bp=case when upper(b)='P' then 0 else greatest(0,2+par+shots-b::integer) end;
 return ap=0 and bp=0;
end;
$function$
;

CREATE OR REPLACE FUNCTION golf_safe_private.validate_score(data jsonb, plan jsonb, pid text, day_no integer, organiser boolean)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare h text;rec jsonb;section jsonb;group_ids jsonb;ids text[];pos integer;target text;fourball boolean;v text;method text=coalesce(plan->'scoringMethods'->>('day'||day_no),'holeByHole');total jsonb;
begin
 if day_no is null or day_no not between 1 and coalesce((plan->>'days')::integer,1) or jsonb_typeof(data) is distinct from 'object' or pg_column_size(data)>120000 then raise exception 'Invalid score record' using errcode='22023';end if;
 if method not in ('holeByHole','fullCardPlayer','finalStableford','finalGross') then raise exception 'Unknown published scoring method';end if;
 for group_ids in select value from jsonb_array_elements(coalesce(plan->'groupSetup'->('day'||day_no)->'groups','[]')) loop
   select array_agg(value order by ordinality) into ids from jsonb_array_elements_text(group_ids) with ordinality where value<>'system-no-partner';
   pos=array_position(ids,pid);exit when pos is not null;
 end loop;
 if not organiser and pos is null then raise exception 'Player is not assigned to this day' using errcode='42501';end if;
 if method='fullCardPlayer' then target=pid;
 elsif pos is not null then
   fourball=golf_safe_private.competition_on(plan,'fourball',day_no);
   if cardinality(ids)=3 or not fourball then target=ids[(pos%cardinality(ids))+1];
   else target=ids[case when pos%2=1 then pos+1 else pos-1 end];end if;
 end if;
 if method in ('finalStableford','finalGross') then
   total=data->'_finalScore';
   if jsonb_typeof(total) is distinct from 'object' or jsonb_typeof(total->'total') is distinct from 'number' or
      (total->>'total') !~ '^[0-9]+$' or (total->>'total')::integer not between (case when method='finalGross' then 1 else 0 end) and 400 or
      (total->>'kind') is distinct from (case when method='finalGross' then 'gross' else 'stableford' end) or nullif(total->>'confirmedAt','') is null then raise exception 'Invalid final score';end if;
   perform (total->>'confirmedAt')::timestamptz;
   if total ? 'putts' and total->>'putts'<>'' and (jsonb_typeof(total->'putts') is distinct from 'number' or (total->>'putts') !~ '^[0-9]+$' or (total->>'putts')::integer not between 0 and 100) then raise exception 'Invalid final putts';end if;
 end if;
 for h,rec in select * from jsonb_each(data) loop
   if h='_meta' then
     if jsonb_typeof(rec) is distinct from 'object' then raise exception 'Invalid card metadata';end if;
     if nullif(rec->>'finalisedAt','') is not null then perform (rec->>'finalisedAt')::timestamptz;end if;
     continue;
   end if;
   if h='_finalScore' and method in ('finalStableford','finalGross') then continue;end if;
   if method in ('finalStableford','finalGross') or h !~ '^([1-9]|1[0-8])$' or jsonb_typeof(rec) is distinct from 'object' then raise exception 'Invalid hole key';end if;
   for section in select value from jsonb_each(rec) where key in ('official','self') loop
     if jsonb_typeof(section) is distinct from 'object' then raise exception 'Invalid score entry';end if;
     v=section->>'gross';if v is not null and v<>'' and upper(v)<>'P' and v !~ '^([1-9]|[12][0-9]|30)$' then raise exception 'Gross score must be 1–30 or P';end if;
     v=section->>'putts';if v is not null and v<>'' and v !~ '^[0-9]$' then raise exception 'Putts must be 0–9';end if;
     if coalesce(section->>'gross','') ~ '^[0-9]+$' and coalesce(section->>'putts','') ~ '^[0-9]+$' and (section->>'putts')::integer>(section->>'gross')::integer then raise exception 'Putts exceed strokes';end if;
   end loop;
   if not organiser then
     if nullif(rec->'self'->>'playerId','') is not null and rec->'self'->>'playerId'<>pid then raise exception 'Incorrect self player' using errcode='42501';end if;
     if nullif(rec->'official'->>'playerId','') is not null and rec->'official'->>'playerId' is distinct from target then raise exception 'Incorrect assigned marker target' using errcode='42501';end if;
     if coalesce((rec->'official'->>'organiserCorrected')::boolean,false) or coalesce((rec->'official'->>'emergencyRecovered')::boolean,false) then raise exception 'Organiser correction required' using errcode='42501';end if;
   end if;
 end loop;
end;
$function$
;

CREATE OR REPLACE FUNCTION golf_safe_private.closed(plan jsonb, day_no integer, pid text, old_data jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 select coalesce(plan->>'status' in ('complete','completed','cancelled','archived'),false)
 or nullif(plan->'roundFinalised'->('day'||day_no)->>pid,'') is not null
 or nullif(old_data->'_meta'->>'finalisedAt','') is not null
 or nullif(old_data->'_finalScore'->>'confirmedAt','') is not null
 or coalesce(plan->'manualScorecards'->('day'||day_no)->>'status'='submitted',false);
$function$
;

CREATE OR REPLACE FUNCTION golf_safe_private.ambrose_roles(p jsonb, d integer, pid text)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare g jsonb;team jsonb;idx integer=0;scorer text;marker text;a jsonb;
begin
 for g in select value from jsonb_array_elements(coalesce(p->'groupSetup'->('day'||d)->'groups','[]')) loop
   if g ? pid then
     select jsonb_agg(value order by ord) into team from jsonb_array_elements_text(g) with ordinality t(value,ord) where value<>'system-no-partner';
     a=p->'ambroseRoleAssignments'->('day'||d)->idx::text;
     scorer=case when team ? coalesce(a->>'scorerId','') then a->>'scorerId' else team->>0 end;
     if coalesce(p->>'ambroseScoringMode','')<>'scorerOnly' then
       select value into marker from jsonb_array_elements_text(team) where value<>scorer order by (value=coalesce(a->>'markerId','')) desc limit 1;
     end if;
     return jsonb_build_object('scorer',scorer,'marker',marker,'team',team,'index',idx);
   end if;idx=idx+1;
 end loop;
 raise exception 'Player is outside the published team' using errcode='42501';
end;$function$
;

CREATE OR REPLACE FUNCTION golf_safe_private.validate_ambrose(data jsonb, plan jsonb, pid text, d integer, cards jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare roles jsonb=golf_safe_private.ambrose_roles(plan,d,pid);h text;r jsonb;other jsonb;partner text;finalising boolean=nullif(data->'_meta'->>'finalisedAt','') is not null;counts jsonb='{}';drive text;minimum integer=coalesce((plan->>'ambroseMinimumDrives')::integer,0);compliant boolean=true;
begin
 if pid is distinct from roles->>'scorer' and pid is distinct from roles->>'marker' then raise exception 'Only the published Ambrose scorer or marker may submit' using errcode='42501';end if;
 partner=case when pid=roles->>'scorer' then roles->>'marker' else roles->>'scorer' end;
 for h,r in select * from jsonb_each(data) where key ~ '^([1-9]|1[0-8])$' loop
   drive=r->'ambrose'->>'drivePlayerId';
   if nullif(drive,'') is not null and not (roles->'team' ? drive) then raise exception 'Selected drive must belong to this team';end if;
   if nullif(drive,'') is not null then counts=jsonb_set(counts,array[drive],to_jsonb(coalesce((counts->>drive)::integer,0)+1));end if;
   if not finalising and partner is not null and nullif(cards->partner->'_meta'->>'finalisedAt','') is not null and (r->'self'->>'gross' is distinct from cards->partner->h->'self'->>'gross' or drive is distinct from cards->partner->h->'ambrose'->>'drivePlayerId') then raise exception 'GOLF_CLOSED: Accepted Ambrose card requires organiser correction' using errcode='42501';end if;
   if finalising then
     if coalesce(r->'self'->>'gross','') !~ '^([1-9]|[12][0-9]|30)$' or nullif(drive,'') is null then raise exception 'Every Ambrose hole needs strokes and a team drive';end if;
     if partner is not null then
       other=cards->partner->h;
       if r->'self'->>'gross' is distinct from other->'self'->>'gross' or drive is distinct from other->'ambrose'->>'drivePlayerId' then raise exception 'Ambrose scorer and marker do not agree online yet';end if;
     end if;
   end if;
 end loop;
 if finalising then
   for h in select generate_series(1,18)::text loop if not (data ? h) then raise exception 'All 18 Ambrose holes are required';end if;end loop;
   for drive in select jsonb_array_elements_text(roles->'team') loop if coalesce((counts->>drive)::integer,0)<minimum then compliant=false;end if;end loop;
   if data->'_meta'->>'ambroseDriveCompliant' is distinct from compliant::text then raise exception 'Ambrose drive compliance must match the selected drives';end if;
 end if;
end;$function$
;

CREATE OR REPLACE FUNCTION golf_safe_private.guard_player(data jsonb, old_data jsonb, plan jsonb, pid text, day_no integer, cards jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare h text;rec jsonb;target text;marker jsonb;putting boolean;ambrose boolean;method text=coalesce(plan->'scoringMethods'->>('day'||day_no),'holeByHole');
begin
 putting=golf_safe_private.competition_on(plan,'teamPutts',day_no);
 ambrose=golf_safe_private.competition_on(plan,'ambrose',day_no);
 if coalesce((data->'_meta'->>'emergencyFinalised')::boolean,false) and data->'_meta'->'emergencyFinalised' is distinct from old_data->'_meta'->'emergencyFinalised' then raise exception 'Organiser acceptance required' using errcode='42501';end if;
 if ambrose then perform golf_safe_private.validate_ambrose(data,plan,pid,day_no,cards);return;end if;
 if method in ('finalStableford','finalGross') then return;end if;
 if method='holeByHole' then
   for h,rec in select * from jsonb_each(data) where key<>'_meta' loop
     target=rec->'official'->>'playerId';
     if target is not null and rec->'official' is distinct from old_data->h->'official' and golf_safe_private.closed(plan,day_no,target,cards->target) then raise exception 'GOLF_CLOSED: Marked card accepted. Use organiser correction.' using errcode='42501';end if;
   end loop;
 end if;
 if nullif(data->'_meta'->>'finalisedAt','') is not null then
   for h in select generate_series(1,18)::text loop
     rec=data->h;
     if nullif(rec->'self'->>'gross','') is null then raise exception 'All 18 self scores are required for acceptance';end if;
     if method='fullCardPlayer' then
       if rec->'official'->>'playerId' is distinct from pid or not golf_safe_private.gross_agree(plan,pid,day_no,h::integer,rec->'self'->>'gross',rec->'official'->>'gross') then raise exception 'Full card entries must agree';end if;
       if putting and (nullif(rec->'self'->>'putts','') is null or nullif(rec->'official'->>'putts','') is null or (rec->'self'->>'putts')::integer is distinct from (rec->'official'->>'putts')::integer) then raise exception 'Putts do not agree';end if;
     elsif ambrose then
       if nullif(rec->'ambrose'->>'drivePlayerId','') is null then raise exception 'Every Ambrose hole requires a selected drive';end if;
     else
       target=rec->'official'->>'playerId';
       if target is null or not golf_safe_private.gross_agree(plan,target,day_no,h::integer,rec->'official'->>'gross',cards->target->h->'self'->>'gross') then raise exception 'Marked card does not agree online yet';end if;
       select value->h->'official' into marker from jsonb_each(cards) where value->h->'official'->>'playerId'=pid limit 1;
       if not golf_safe_private.gross_agree(plan,pid,day_no,h::integer,rec->'self'->>'gross',marker->>'gross') then raise exception 'Own card does not agree online yet';end if;
       if putting and (nullif(rec->'self'->>'putts','') is null or nullif(rec->'official'->>'putts','') is null or (rec->'self'->>'putts')::integer is distinct from (marker->>'putts')::integer or (rec->'official'->>'putts')::integer is distinct from (cards->target->h->'self'->>'putts')::integer) then raise exception 'Putts do not agree online yet';end if;
     end if;
   end loop;
 end if;
end;
$function$
;

CREATE OR REPLACE FUNCTION golf_safe_private.round_settings(p jsonb, d integer)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 select jsonb_build_object('course',p->('course'||d),'groups',p->'groupSetup'->('day'||d)->'groups',
 'starts',p->'groupSetup'->('day'||d)->'starts','fields',coalesce(p->'dayFields'->('day'||d),p->'confirmed'),
 'tee',p->'teeSelection'->('day'||d),'categoryTees',p->'teeSelectionByCategory'->('day'||d),
 'handicaps',p->'dailyHandicaps'->('day'||d),'teeHandicaps',p->'teeHandicaps'->('day'||d),
 'startMethod',coalesce(p->'startMethods'->('day'||d),p->'startMethod'),'startHoles',coalesce(p->'startHoles'->('day'||d),p->'twoTeeStarts'->('day'||d)),
 'method',coalesce(p->'scoringMethods'->>('day'||d),'holeByHole'),'ambroseRoles',p->'ambroseRoleAssignments'->('day'||d),
 'ambroseMode',p->'ambroseScoringMode','minimumDrives',p->'ambroseMinimumDrives','date',coalesce(p->'dayDates'->('day'||d),to_jsonb((p->>'date')::date+d-1)),'zone',p->'timeZone','startTimes',p->'startTimes'->('day'||d),'interval',p->'teeIntervals'->('day'||d),'identity',golf_safe_private.round_identity(p,d));
$function$
;

CREATE OR REPLACE FUNCTION golf_safe_private.validate_substitution(before_plan jsonb, after_plan jsonb, cards jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare slot text; history jsonb; prior jsonb; addition jsonb; first_day integer; previous_count integer; d integer;
begin
 if coalesce(before_plan->'playerSubstitutions','{}')=coalesce(after_plan->'playerSubstitutions','{}') then return;end if;
 if jsonb_typeof(after_plan->'playerSubstitutions') is distinct from 'object' then raise exception 'Substitution history cannot be removed';end if;
 for slot,prior in select key,value from jsonb_each(coalesce(before_plan->'playerSubstitutions','{}')) loop
  if not (after_plan->'playerSubstitutions' ? slot) then raise exception 'Substitution history cannot be removed';end if;
 end loop;
 for slot,history in select key,value from jsonb_each(after_plan->'playerSubstitutions') loop
  prior=coalesce(before_plan->'playerSubstitutions'->slot,'[]');
  if history=prior then continue;end if;
  if jsonb_typeof(history) is distinct from 'array' or jsonb_typeof(prior) is distinct from 'array' then raise exception 'Invalid substitution history';end if;
  previous_count=jsonb_array_length(prior);
  if jsonb_array_length(history)<>previous_count+1 or (select coalesce(jsonb_agg(value order by ord),'[]') from jsonb_array_elements(history) with ordinality h(value,ord) where ord<=previous_count) is distinct from prior then raise exception 'Earlier substitution history is immutable';end if;
  addition=history->previous_count; first_day=(addition->>'fromDay')::integer;
  if coalesce((before_plan->>'locked')::boolean,false) is not true or first_day is null or first_day not between 1 and (before_plan->>'days')::integer or (previous_count>0 and first_day<=(prior->(previous_count-1)->>'fromDay')::integer) then raise exception 'Invalid substitution round';end if;
  if length(trim(coalesce(addition->'replacement'->>'name','')))=0 or length(addition->'replacement'->>'name')>120 or nullif(addition->'replacement'->>'id','') is null or (addition->'replacement'->>'ga')::numeric not between -10 and 54 or addition->'replacement'->>'ga' is null then raise exception 'Invalid substitute identity or handicap';end if;
  if not exists(select 1 from jsonb_array_elements_text(coalesce(before_plan->'dayFields'->('day'||first_day),before_plan->'confirmed','[]')) value where value=slot) then raise exception 'Substitution position is outside the round';end if;
  if exists(select 1 from jsonb_array_elements(coalesce(cards,'[]')) c where (c->>'day')::integer>=first_day and nullif(c->'score_data'->'_finalScore'->>'confirmedAt','') is not null) then raise exception 'Final total already accepted in an affected round';end if;
  if exists(select 1 from jsonb_array_elements(coalesce(cards,'[]')) c cross join lateral jsonb_each(c->'score_data') h where (c->>'day')::integer>=first_day and h.key ~ '^([1-9]|1[0-8])$' and (nullif(h.value->'self'->>'gross','') is not null or nullif(h.value->'self'->>'putts','') is not null or nullif(h.value->'official'->>'gross','') is not null or nullif(h.value->'official'->>'putts','') is not null)) then raise exception 'Scoring has begun in an affected round. Substitution blocked.';end if;
  for d in first_day..(before_plan->>'days')::integer loop
   if coalesce(before_plan->'manualScorecards'->('day'||d)->'groups','{}')<>'{}'::jsonb then raise exception 'Paper card entry has begun in an affected round';end if;
  end loop;
  for d in 1..first_day-1 loop
   if before_plan->'dailyHandicaps'->('day'||d) is distinct from after_plan->'dailyHandicaps'->('day'||d) or before_plan->'teeHandicaps'->('day'||d) is distinct from after_plan->'teeHandicaps'->('day'||d) then raise exception 'Earlier round handicaps cannot change during substitution';end if;
  end loop;
  if before_plan->'groupSetup' is distinct from after_plan->'groupSetup' or before_plan->'dayFields' is distinct from after_plan->'dayFields' or before_plan->'capTeams' is distinct from after_plan->'capTeams' then raise exception 'Substitution must keep the existing event positions';end if;
 end loop;
end;$function$
;

CREATE OR REPLACE FUNCTION golf_safe_private.scoring_is_open(p jsonb, d integer)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare date_value date;tee time;zone text;opens timestamptz;key text='day'||d;
begin
 if coalesce(p->'scoringOpenedEarly'->>key,'') not in ('','false','null') then return true;end if;
 date_value=coalesce(nullif(p->'dayDates'->>key,'')::date,nullif(p->>'date','')::date+d-1);
 if date_value is null then return false;end if;
 zone=coalesce(nullif(p->>'timeZone',''),'Australia/Sydney');
 if not exists(select 1 from pg_timezone_names where name=zone) then raise exception 'Invalid event time zone';end if;
 select min(value::time) into tee from jsonb_array_elements_text(coalesce(p->'startTimes'->key,'["07:30"]')) with ordinality t(value,n)
 where n=1 or coalesce(p->'startMethods'->>key,p->>'startMethod','single')='two';
 opens=((date_value+coalesce(tee,'07:30'::time)) at time zone zone)-interval '15 minutes';
 return now()>=opens;
end;$function$;

create or replace function golf_safe_private.scoring_started(eid uuid,d integer) returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores)s where s.event_id=eid and s.day=d and
 (nullif(s.score_data->'_finalScore'->>'confirmedAt','') is not null or exists(select 1 from jsonb_each(s.score_data)h where h.key~'^([1-9]|1[0-8])$' and
 (nullif(h.value->'self'->>'gross','') is not null or nullif(h.value->'official'->>'gross','') is not null or nullif(h.value->'self'->>'putts','') is not null or nullif(h.value->'official'->>'putts','') is not null))))
 or exists(select 1 from ges_private.live_events e where e.id=eid and coalesce(e.event_data->'event'->'manualScorecards'->('day'||d)->'groups','{}')<>'{}'::jsonb);
$$;
create or replace function golf_safe_private.validate_round_settings(eid uuid,before_plan jsonb,after_plan jsonb) returns void language plpgsql set search_path='' as $$
declare d integer;begin
 for d in 1..coalesce((before_plan->>'days')::integer,1) loop
  if golf_safe_private.scoring_started(eid,d) and (d>coalesce((after_plan->>'days')::integer,0) or golf_safe_private.round_settings(before_plan,d) is distinct from golf_safe_private.round_settings(after_plan,d)) then
   raise exception 'Scoring has begun: this day''s players, handicap, course, tee, start and scoring roles are locked' using errcode='42501';
  end if;
 end loop;
end;$$;


CREATE OR REPLACE FUNCTION ges_private.live_call(p_action text, p_args jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare eid uuid; e ges_private.live_events; d public.ges_events;g public.ges_groups;pid text; tok uuid;is_owner boolean;is_member boolean;is_spectator boolean;payload jsonb;plan jsonb;players jsonb;row jsonb;courses jsonb;result jsonb;expected bigint;day_no integer;cards jsonb;
begin
 if p_action in ('create','update','sync_players','archive','release','save_score','correct_score','safe_retain','safe_list','safe_status','safe_resolve','load','load_round') then eid=(p_args->>'event_id')::uuid; end if;
 if p_action in ('invitation','join','spectate') then select id into eid from ges_private.live_events where join_code=upper(trim(p_args->>'code')) and status<>'archived'; end if;
 if p_action='create' then
  select * into d from public.ges_events where id=(p_args->>'draft_id')::uuid for update;
  if not found or auth.uid() is null or not public.ges_can_access(d.group_id) then raise exception 'Approved organiser access required' using errcode='42501'; end if;
  select * into g from public.ges_groups where id=d.group_id;
  if not g.enabled or g.setup_status<>'active' then raise exception 'Group activation required' using errcode='42501'; end if;
  select id into eid from ges_private.live_events where draft_id=d.id;
 end if;
 if p_action='safe_resolve' then select event_id into eid from golf_safe_private.conflicts where id=(p_args->>'id')::uuid;end if;
 if eid is not null then
  if p_action in ('load','load_round','invitation','safe_list','safe_status') then select * into e from ges_private.live_events where id=eid;
  else select * into e from ges_private.live_events where id=eid for update;end if;
 end if;
 if eid is not null then
  is_owner=ges_private.live_owner(eid);
  tok=nullif(p_args->>'token','')::uuid;
  is_member=tok is not null and exists(select 1 from ges_private.live_players where event_id=eid and token=tok);
  is_spectator=tok is not null and exists(select 1 from ges_private.live_spectators where event_id=eid and token=tok);
  if not exists(select 1 from public.ges_groups where id=e.group_id and enabled and setup_status='active' and archived_at is null) then raise exception 'Group access suspended' using errcode='42501'; end if;
 end if;
 if p_action in ('create','update') then
  if p_action='update' and not coalesce(is_owner,false) then raise exception 'Organiser access required' using errcode='42501'; end if;
  if p_action='update' then select * into d from public.ges_events where id=e.draft_id for update;select * into g from public.ges_groups where id=d.group_id; end if;
  payload=p_args->'payload';plan=payload->'event';players=payload->'players';
  if jsonb_typeof(plan) is distinct from 'object' or jsonb_typeof(players) is distinct from 'array' or pg_column_size(payload)>1500000 then raise exception 'Invalid event publication'; end if;
  if not public.ges_plan_courses_allowed(plan,ges_private.event_course_ids(g.id,d.id)) then raise exception 'Only approved courses may be published'; end if;
  if coalesce((plan->>'fieldSize')::integer,0) not between 1 and least(60,g.golfer_count) or jsonb_array_length(players)=0 or (select count(distinct golf_safe_private.shared_slot(plan,value->>'id')) from jsonb_array_elements(players))>g.golfer_count then raise exception 'Publish between 1 and % approved active golfers',least(60,g.golfer_count); end if;
  if (select count(distinct value->>'id') from jsonb_array_elements(players))<>jsonb_array_length(players) then raise exception 'Duplicate players in publication'; end if;
  for row in select value from jsonb_array_elements(players) loop
   if not exists(select 1 from public.ges_players where id::text=row->>'id' and group_id=g.id and (active or golf_safe_private.shared_slot(plan,row->>'id')<>row->>'id')) then raise exception 'Publication includes a player outside the active group'; end if;
  end loop;
  if eid is not null then perform golf_safe_private.validate_round_settings(eid,e.event_data->'event',plan);end if;
  if p_action='update' then
   perform golf_safe_private.validate_substitution(e.event_data->'event',plan,(select coalesce(jsonb_agg(jsonb_build_object('day',day,'score_data',score_data)),'[]') from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores) s where event_id=eid));
  end if;
  perform golf_safe_private.validate_shared_positions(e.event_data->'event',plan,players,least((plan->>'fieldSize')::integer,g.golfer_count));
  -- Rebuild public-facing player and course records from trusted records. Contacts stay private.
  select jsonb_agg(jsonb_build_object('id',p.id,'name',coalesce((plan->'playerSubstitutions'->(p.id::text))->-1->'replacement'->>'name',p.name),'ga',plan->'gaHandicaps'->(p.id::text),'rosterActive',true,'golfLink','','homeClub','','notes','')) into players from public.ges_players p where p.group_id=g.id and p.id::text in (select value->>'id' from jsonb_array_elements(payload->'players'));
  if eid is null then perform ges_private.assert_current_course_snapshots(plan,d.planning_data->'courseSnapshots');end if;
  courses=golf_master_private.event_cards(plan,d.planning_data->'courseSnapshots');
  if eid is not null then select jsonb_agg(coalesce((select old_card from jsonb_array_elements(e.event_data->'courses')old_card where old_card->>'id'=new_card->>'id' and exists(select 1 from generate_series(1,(e.event_data->'event'->>'days')::integer)as ds(day_index) where golf_safe_private.scoring_started(eid,ds.day_index) and old_card->>'id'=e.event_data->'event'->>('course'||ds.day_index)) limit 1),new_card)) into courses from jsonb_array_elements(courses)new_card;end if;
  if eid is not null and exists(select 1 from jsonb_array_elements(e.event_data->'courses') old_card where exists(select 1 from generate_series(1,(e.event_data->'event'->>'days')::integer)as ds(day_index) where golf_safe_private.scoring_started(eid,ds.day_index) and old_card->>'id'=e.event_data->'event'->>('course'||ds.day_index)) and not exists(select 1 from jsonb_array_elements(courses)new_card where new_card=old_card)) then raise exception 'Scored course cards are frozen' using errcode='42501';end if;
  if eid is not null and (e.event_data->'event'->>'days') is not distinct from (plan->>'days') and not exists(select 1 from generate_series(1,(plan->>'days')::integer) day where (e.event_data->'event'->>('course'||day)) is distinct from (plan->>('course'||day))) then courses=e.event_data->'courses'; end if;
  payload=jsonb_build_object('event',plan,'players',players,'courses',courses);
  if eid is null then
   insert into ges_private.live_events(draft_id,group_id,name,event_data,status) values(d.id,g.id,plan->>'name',payload,case when coalesce((plan->>'locked')::boolean,false) then 'locked' else 'setup' end) returning * into e;eid=e.id;
  else
   if p_action='update' and e.revision is distinct from (p_args->>'expected_revision')::bigint then raise exception 'Published event changed. Refresh before updating.' using errcode='40001'; end if;
   insert into golf_safe_private.corrections(event_id,actor,reason,before_data,after_data) values(eid,auth.uid(),'Organiser event plan update',e.event_data,payload);
   update ges_private.live_events set event_data=payload,name=plan->>'name',status=case when coalesce((plan->>'locked')::boolean,false) then 'locked' else 'setup' end,revision=revision+1,updated_at=now() where id=eid returning * into e;
  end if;
  insert into ges_private.live_players(event_id,player_id,display_name,player_data) select eid,value->>'id',value->>'name',jsonb_build_object('dailyHandicaps',p_args->'player_rows') from jsonb_array_elements(players) on conflict(event_id,player_id) do update set display_name=excluded.display_name;
  -- Retain connected historical rows once scoring exists; never silently delete scores.
  if exists(select 1 from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores) s where s.event_id=eid and s.scorer_player_id not in(select value->>'id' from jsonb_array_elements(players))) then raise exception 'Players with saved scores cannot be removed from a published event'; end if;
  delete from ges_private.live_players where event_id=eid and player_id not in(select value->>'id' from jsonb_array_elements(players));
  update public.ges_events set name=plan->>'name',event_date=(plan->>'date')::date,field_size=(plan->>'fieldSize')::integer,planning_data=jsonb_set(planning_data,'{event}',plan),revision=revision+1,updated_at=now() where id=d.id;
  return jsonb_build_object('event_id',eid,'id',eid,'join_code',e.join_code,'revision',e.revision,'updated_at',e.updated_at,'draft_revision',(select revision from public.ges_events where id=d.id));
 elsif p_action='invitation' then
  if eid is null then return '[]'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('event_name',e.name,'event_id',eid,'player_id',p.player_id,'display_name',p.display_name,'already_joined',p.token is not null) order by p.display_name) from ges_private.live_players p where p.event_id=eid),'[]');
 elsif p_action='join' then
  if eid is null then raise exception 'Event code not found'; end if;pid=p_args->>'player_id';
  select token into tok from ges_private.live_players where event_id=eid and player_id=pid;
  if not found then raise exception 'Choose a player in this event'; end if;
  if tok is not null and tok::text is distinct from p_args->>'token' then raise exception 'Player already joined. Ask the organiser to release the phone.'; end if;
  tok=coalesce(tok,gen_random_uuid());update ges_private.live_players set token=tok,joined_at=now() where event_id=eid and player_id=pid;
  return jsonb_build_object('event_id',eid,'token',tok);
 elsif p_action='spectate' then
  if eid is null then raise exception 'Event code not found'; end if;
  tok=gen_random_uuid();insert into ges_private.live_spectators values(eid,tok);return jsonb_build_object('event_id',eid,'token',tok);
 elsif p_action='load_round' then
  pid=p_args->>'player_id';day_no=(p_args->>'day')::integer;
  if not coalesce(is_owner,false) and not exists(select 1 from ges_private.live_players where event_id=eid and player_id=pid and token=tok) then raise exception 'Own scorecard connection required' using errcode='42501';end if;
  if day_no is null or day_no not between 1 and coalesce((e.event_data->'event'->>'days')::integer,1) then raise exception 'Invalid score day' using errcode='22023';end if;
  select to_jsonb(s) into result from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores)s where event_id=eid and day=day_no and scorer_player_id=pid;
  return result;
 elsif p_action='load' then
  if eid is null or not (coalesce(is_owner,false) or coalesce(is_member,false) or coalesce(is_spectator,false)) then raise exception 'Event connection required' using errcode='42501'; end if;
  return ges_private.live_bundle(eid)||jsonb_build_object('pendingConflictCount',(select count(*) from golf_safe_private.conflicts where event_id=eid and resolved_at is null));
 elsif p_action in ('safe_retain','safe_list','safe_status','safe_resolve') then
  return golf_safe_private.control(substr(p_action,6),p_args,coalesce(is_owner,false),coalesce(is_member,false));
 elsif p_action in ('save_score','correct_score') then
  pid=p_args->>'player_id';day_no=(p_args->>'day')::integer;
  if not coalesce(is_owner,false) and not exists(select 1 from ges_private.live_players where event_id=eid and player_id=pid and token=tok) then raise exception 'Cannot save another player''s scoring record' using errcode='42501'; end if;
  if p_action='correct_score' and (not coalesce(is_owner,false) or length(trim(coalesce(p_args->>'reason','')))<3) then raise exception 'Audited organiser correction required' using errcode='42501';end if;
  if not exists(select 1 from ges_private.live_players where event_id=eid and player_id=pid) then raise exception 'Player outside event';end if;
  if e.status<>'locked' and p_action<>'correct_score' then raise exception 'The organiser must publish the final update before scoring'; end if;
  if day_no not between 1 and coalesce((e.event_data->'event'->>'days')::integer,1) or jsonb_typeof(p_args->'score_data') is distinct from 'object' or pg_column_size(p_args->'score_data')>120000 then raise exception 'Invalid score record'; end if;
  if coalesce(e.event_data->'event'->'sharedPositions','{}')<>'{}'::jsonb and not exists(select 1 from jsonb_array_elements_text(coalesce(e.event_data->'event'->'dayFields'->('day'||day_no),'[]')) where value=pid) then raise exception 'This golfer is not assigned to this day' using errcode='42501';end if;
  if not coalesce(is_owner,false) and not golf_safe_private.scoring_is_open(e.event_data->'event',day_no) then raise exception 'Scoring has not opened yet' using errcode='42501';end if;
  select revision into expected from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores) all_scores where event_id=eid and day=day_no and scorer_player_id=pid;
  if expected is distinct from (p_args->>'expected_revision')::bigint then raise exception 'Scores changed on another device. Refresh before saving.' using errcode='40001'; end if;
  select score_data into row from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores) s where event_id=eid and day=day_no and scorer_player_id=pid;
  if row is not distinct from p_args->'score_data' then return jsonb_build_object('revision',expected,'saved_data',row);end if;
  if p_action='correct_score' then
   insert into golf_safe_private.corrections(event_id,day,player_id,actor,reason,before_data,after_data) values(eid,day_no,pid,auth.uid(),p_args->>'reason',row,p_args->'score_data');
  elsif golf_safe_private.closed(e.event_data->'event',day_no,pid,row) then raise exception 'GOLF_CLOSED: Card accepted. Use organiser correction.' using errcode='42501';end if;
  perform golf_safe_private.validate_score(p_args->'score_data',(e.event_data->'event')||jsonb_build_object('_scoreAcceptanceCourses',e.event_data->'courses'),pid,day_no,coalesce(is_owner,false));
  if not coalesce(is_owner,false) then
   select jsonb_object_agg(scorer_player_id,score_data) into cards from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores) s where event_id=eid and day=day_no;
   perform golf_safe_private.guard_player(p_args->'score_data',row,(e.event_data->'event')||jsonb_build_object('_scoreAcceptanceCourses',e.event_data->'courses'),pid,day_no,coalesce(cards,'{}'));
  end if;

  if day_no>2 then insert into ges_private.live_trip_scores(event_id,day,scorer_player_id,score_data) values(eid,day_no,pid,p_args->'score_data') on conflict(event_id,day,scorer_player_id) do update set score_data=excluded.score_data,revision=live_trip_scores.revision+1,updated_at=now() returning jsonb_build_object('revision',revision,'updated_at',updated_at,'saved_data',score_data) into result; else insert into ges_private.live_scores(event_id,day,scorer_player_id,score_data) values(eid,day_no,pid,p_args->'score_data') on conflict(event_id,day,scorer_player_id) do update set score_data=excluded.score_data,revision=live_scores.revision+1,updated_at=now() returning jsonb_build_object('revision',revision,'updated_at',updated_at,'saved_data',score_data) into result;end if;return result;
 elsif p_action in ('release','archive','sync_players') then
  if not coalesce(is_owner,false) then raise exception 'Organiser access required' using errcode='42501'; end if;
  if p_action='release' then update ges_private.live_players set token=null,joined_at=null where event_id=eid and player_id=p_args->>'player_id';return '{}';
  elsif p_action='archive' then update ges_private.live_events set status='archived',revision=revision+1,updated_at=now() where id=eid;return jsonb_build_object('id',eid,'name',e.name,'join_code',e.join_code);
  else return '{}';end if;
 elsif p_action='list' then
  if auth.uid() is null then return '[]'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'name',x.name,'join_code',x.join_code,'status',x.status,'updated_at',x.updated_at,'draft_id',x.draft_id) order by x.updated_at desc) from (select * from ges_private.live_events v where ges_private.live_owner(v.id) and (p_args->>'group_id' is null or v.group_id=(p_args->>'group_id')::uuid) and (case when coalesce((p_args->>'archived')::boolean,false) then v.status='archived' else v.status<>'archived' end) order by updated_at desc limit 100) x),'[]');
 end if;
 raise exception 'Unknown live event action';
end; $function$
;

CREATE OR REPLACE FUNCTION public.ges_save_event(p_event_id uuid, p_expected_revision bigint, p_name text, p_date date, p_field_size integer, p_planning_data jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare live_id uuid;target public.ges_events;result bigint;allowed text[];plan jsonb;payload jsonb;cid text;s jsonb;c public.ges_courses;doc jsonb;snapshots jsonb='[]';saved_at timestamptz;saved_revision bigint;
begin
 select * into target from public.ges_events where id=p_event_id for update;
 if not found or not public.ges_can_access(target.group_id) then raise exception 'Group access denied' using errcode='42501';end if;
 if target.status<>'draft' then raise exception 'Completed event planning is read-only';end if;
 if target.revision is distinct from p_expected_revision then raise exception 'Event changed on another device. Refresh before saving.' using errcode='40001';end if;
 payload=p_planning_data;plan=payload->'event';
 select id into live_id from ges_private.live_events where draft_id=target.id;
 if live_id is not null then perform golf_safe_private.validate_round_settings(live_id,target.planning_data->'event',plan);end if;
 if pg_column_size(payload)>1500000 or jsonb_typeof(payload) is distinct from 'object' then raise exception 'Invalid draft';end if;
 if plan is not null then
  if jsonb_typeof(plan)<>'object' then raise exception 'Invalid event plan';end if;
  select ges_private.event_course_ids(id,target.id) into allowed from public.ges_groups where id=target.group_id and enabled and setup_status='active';
  if not public.ges_plan_courses_allowed(plan,allowed) then raise exception 'Choose owner-approved courses before saving';end if;
  if coalesce((plan->>'days')::integer,0) not between 1 and 7 then raise exception 'Choose 1–7 playing days';end if;
  for cid in select distinct plan->>('course'||day) from generate_series(1,(plan->>'days')::integer) day loop
   doc=null;saved_at=null;saved_revision=null;
   select value into s from jsonb_array_elements(coalesce(payload->'courseSnapshots','[]')) where value->>'id'=cid;
   if s is null then select value into s from jsonb_array_elements(coalesce(target.planning_data->'courseSnapshots','[]')) where value->>'id'=cid;end if;
   if s is not null then
    if not exists(select 1 from ges_private.live_events where draft_id=target.id) then perform ges_private.assert_current_course_snapshots(plan,jsonb_build_array(s));end if;
    select data,h.saved_at,h.revision into doc,saved_at,saved_revision from golf_master_private.history h where h.course_id=cid and (case when s->>'revision' is not null then h.revision=(s->>'revision')::bigint else h.saved_at=(s->>'updated_at')::timestamptz end);
    if doc is null then raise exception 'Saved course card could not be verified. Refresh draft course cards from master.';end if;
   else select * into c from public.ges_courses where id=cid;doc=c.details;saved_at=c.updated_at;saved_revision=c.revision;end if;
   if doc is null then raise exception 'Course unavailable';end if;
   snapshots=snapshots||jsonb_build_array(jsonb_build_object('id',cid,'name',doc->>'name','details',doc,'updated_at',saved_at,'revision',saved_revision));
  end loop;
  payload=jsonb_set(payload,'{courseSnapshots}',snapshots);
 end if;
 update public.ges_events set name=trim(p_name),event_date=p_date,field_size=p_field_size,planning_data=payload,revision=revision+1,updated_at=now() where id=p_event_id returning revision into result;
 return result;
end;$function$
;

revoke all on function golf_safe_private.competition_on(jsonb,text,integer) from public,anon,authenticated;

revoke all on function golf_safe_private.gross_agree(jsonb,text,integer,integer,text,text) from public,anon,authenticated;

revoke all on function golf_safe_private.validate_score(jsonb,jsonb,text,integer,boolean) from public,anon,authenticated;

revoke all on function golf_safe_private.closed(jsonb,integer,text,jsonb) from public,anon,authenticated;

revoke all on function golf_safe_private.ambrose_roles(jsonb,integer,text) from public,anon,authenticated;

revoke all on function golf_safe_private.validate_ambrose(jsonb,jsonb,text,integer,jsonb) from public,anon,authenticated;

revoke all on function golf_safe_private.guard_player(jsonb,jsonb,jsonb,text,integer,jsonb) from public,anon,authenticated;

revoke all on function golf_safe_private.round_settings(jsonb,integer) from public,anon,authenticated;

revoke all on function golf_safe_private.validate_substitution(jsonb,jsonb,jsonb) from public,anon,authenticated;

revoke all on function golf_safe_private.scoring_is_open(jsonb,integer) from public,anon,authenticated;

revoke all on function golf_safe_private.round_identity(jsonb,integer) from public,anon,authenticated;

revoke all on function golf_safe_private.scoring_started(uuid,integer) from public,anon,authenticated;

revoke all on function golf_safe_private.validate_round_settings(uuid,jsonb,jsonb) from public,anon,authenticated;
