-- The organiser can keep player score entry closed after the scheduled cutoff.
CREATE OR REPLACE FUNCTION golf_safe_private.scoring_is_open(p jsonb, d integer)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare date_value date;tee time;zone text;opens timestamptz;key text='day'||d;
begin
 if coalesce(p->'scoringOpenedEarly'->>key,'') not in ('','false','null') then return true;end if;
 if p->'scoringOpeningMode'->>key='organiser' then return false;end if;
 date_value=coalesce(nullif(p->'dayDates'->>key,'')::date,nullif(p->>'date','')::date+d-1);
 if date_value is null then return false;end if;
 zone=coalesce(nullif(p->>'timeZone',''),'Australia/Sydney');
 if not exists(select 1 from pg_timezone_names where name=zone) then raise exception 'Invalid event time zone';end if;
 select min(value::time) into tee from jsonb_array_elements_text(coalesce(p->'startTimes'->key,'["07:30"]')) with ordinality t(value,n)
 where n=1 or coalesce(p->'startMethods'->>key,p->>'startMethod','single')='two';
 opens=((date_value+coalesce(tee,'07:30'::time)) at time zone zone)-interval '15 minutes';
 return now()>=opens;
end;$function$;

-- Arrival and on-the-day handicap entries belong to the source event only.
create or replace function public.ges_repeat_event(p_event_id uuid,p_expected_revision bigint,p_name text,p_date date,p_request_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare source public.ges_events;existing public.ges_events;gid uuid;doc jsonb;plan jsonb;key text;value jsonb;
begin
 select * into source from public.ges_events where id=p_event_id for update;
 if not found or not public.ges_can_access(source.group_id) then raise exception 'Approved organiser access required' using errcode='42501';end if;
 if not exists(select 1 from public.ges_groups where id=source.group_id and enabled and archived_at is null and setup_status='active') then raise exception 'Active group required' using errcode='42501';end if;
 if p_request_id is null or length(trim(p_name)) not between 1 and 120 or p_date is null then raise exception 'Name, date and fresh request ID required';end if;
 select * into existing from public.ges_events where id=p_request_id;
 if found then
  if existing.group_id=source.group_id and existing.planning_data->>'repeatedFrom'=source.id::text and existing.planning_data->>'repeatActor'=auth.uid()::text then return existing.id;end if;
  raise exception 'Repeat request ID already used';
 end if;
 if source.revision is distinct from p_expected_revision then raise exception 'Source event changed. Refresh first' using errcode='PT409';end if;
 doc=source.planning_data;plan=coalesce(doc->'event','{}');
 plan=plan-array['scoring','roundFinalised','prizesAwarded','awardedResults','finalResults','lastFinalResults','historyRecordedAt','cloudEventId','pastCloudEventId','publicationId','workspaceId','id','joinCode','courseSnapshot','roundClosedAt','scoringOpenedEarly','starterRegistration','manualScorecards','finalScores','fullCardDrafts','organiserCorrections','emergencyRecoveryLog','emergencyReplacements','lockedAt','publishedAt','finalUpdateAt','previewPublishedAt','cancelledAt','playerStartingHoleNotice','playerVerificationStage','returnToMarkedVerification','handicapHistoryRecordedAt','playerPreviewAck','pastEventReadOnly','archivedJoinCode','draftStep','setupStage'];
 for key in select jsonb_object_keys(plan) loop if key like 'player%' and key not in ('playerSubstitutions') then plan=plan-key;end if;end loop;
 -- Never copy layout overlays/history or player acknowledgement state to the next event.
 plan=plan-'courseLayouts'-'layoutHistory'-'playerLayoutAck'-'cancelledRounds';
 -- Event-specific substitutions must never become the next event's player identity.
 plan=plan-'playerSubstitutions';
 plan=plan||jsonb_build_object('name',trim(p_name),'date',p_date,'status','planned','locked',false);
 if jsonb_typeof(plan->'dayDates')='object' then
  for key,value in select * from jsonb_each(plan->'dayDates') loop
   plan=jsonb_set(plan,array['dayDates',key],to_jsonb(((value#>>'{}')::date+(p_date-source.event_date))::text));
  end loop;
 end if;
 -- Keep the source event's official course card snapshots unchanged.
 doc=jsonb_build_object('event',plan,'courseSnapshots',coalesce(doc->'courseSnapshots','[]'),'repeatedFrom',source.id,'repeatActor',auth.uid());
 insert into public.ges_events(id,group_id,name,event_date,field_size,status,planning_data,results_data) values(p_request_id,source.group_id,trim(p_name),p_date,source.field_size,'draft',doc,'{}');
 return p_request_id;
end;$$;
