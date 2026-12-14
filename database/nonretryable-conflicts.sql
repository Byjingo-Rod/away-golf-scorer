-- Scoped to the two save functions that produced confirmed retry loops.
-- PT409 returns an ordinary HTTP conflict; 40001 triggers PostgREST 14 retries.
-- Other conflict handlers are deliberately outside this incident repair.
DO $repair$
DECLARE signature text; function_id regprocedure; definition text;
BEGIN
 FOREACH signature IN ARRAY ARRAY[
  'ges_private.live_call(text,jsonb)',
  'public.golf_safe_away_save(text,uuid,integer,text,jsonb,bigint,boolean,text,text)'
 ] LOOP
  function_id=to_regprocedure(signature);
  IF function_id IS NULL THEN CONTINUE; END IF;
  definition=pg_get_functiondef(function_id);
  IF definition ~* 'errcode\s*=\s*''40001''' THEN
   EXECUTE regexp_replace(definition, '(errcode\s*=\s*)''40001''', '\1''PT409''', 'gi');
  END IF;
 END LOOP;
END $repair$;
