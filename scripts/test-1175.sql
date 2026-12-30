-- Self-test for 1175 (voice call switch). Rolled back.
begin;
do $$
declare s record; v uuid; j jsonb; k bigint; n int;
begin
  select x.id, x.org_id into s from public.school x join core.organisation o on o.id = x.org_id where o.account_id is not null order by x.id limit 1;
  if s.id is null then raise notice 'no institution to test with'; return; end if;
  v := core.account_of_org(s.org_id);
  delete from core.ai_feature where account_id = v and feature = 'voice_call';
  if core.voice_state(s.id) is not null then raise exception 'FAIL 1: on without the switch'; end if;
  update core.ai_job set key_id = null where feature = 'voice_call'; get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL 2: no job row'; end if;
  perform core.ai_set_feature(s.org_id, 'voice_call', true, 'qa');
  j := core.voice_state(s.id);
  if j ->> 'org' <> s.org_id::text or (j ->> 'ready')::boolean then raise exception 'FAIL 3: %', j; end if;
  update core.institution_account set name = 'QA 1175 College' where id = v;
  if (core.voice_state(s.id) ->> 'test')::boolean then raise exception 'FAIL 4: a real institution counted as a test one'; end if;
  begin perform core.ai_begin(s.org_id, 'voice_call', 'qa-1175-a', 0, 'qa'); raise exception 'FAIL 5: ran without a key'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  k := core.ai_key_save('{"kind":"claude","name":"QA 1175","model":"m-1","secret":"qa-secret-1175"}', 'qa');
  perform core.ai_job_set('voice_call', k, null, null, 'qa');
  if not (core.voice_state(s.id) ->> 'ready')::boolean then raise exception 'FAIL 6'; end if;
  update core.ai_account set balance_paise = 100000 where account_id = v;
  if core.ai_begin(s.org_id, 'voice_call', 'qa-1175-b', 0, 'qa') ->> 'secret' <> 'qa-secret-1175' then raise exception 'FAIL 7'; end if;
  perform core.ai_end('qa-1175-b', true, 900, 100, null);
  if (select tokens from core.ai_use where account_id = v and ref = 'qa-1175-b' and kind = 'use') <> 1000 then raise exception 'FAIL 8: not counted'; end if;
  perform core.ai_set_feature(s.org_id, 'voice_call', false, 'qa');
  if core.voice_state(s.id) is not null then raise exception 'FAIL 9: still on'; end if;
  if has_function_privilege('authenticated', 'core.voice_state(bigint)', 'execute') then raise exception 'FAIL 10: people can call it'; end if;
end $$;
rollback;
