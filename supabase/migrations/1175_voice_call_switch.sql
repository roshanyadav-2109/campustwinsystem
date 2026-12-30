-- Voice call (owner, 30 Dec 2026): a student, a parent or a teacher talks to a helper inside CampusTwin. Off for every institution until our
-- console switches it on (the same switches as the other AI features, 1165). What it says comes from the institution's own records, read as the
-- signed-in person. With a key chosen for it (Console, AI keys) each answer is paid by tokens from the institution's balance.
do $$
declare c record;
begin
  for c in select conrelid::regclass::text t, conname from pg_constraint
    where contype = 'c' and conrelid in ('core.ai_feature'::regclass, 'core.ai_ask'::regclass, 'core.ai_job'::regclass) and conname in ('ai_feature_feature_check', 'ai_ask_feature_check', 'ai_job_feature_check') loop
    execute format('alter table %s drop constraint %I', c.t, c.conname);
  end loop;
end $$;
alter table core.ai_feature add constraint ai_feature_feature_check check (feature in ('ai_calling', 'call_summary', 'call_first', 'ready_reply', 'lesson_plan', 'remarks', 'complaints', 'bills', 'voice_call'));
alter table core.ai_ask add constraint ai_ask_feature_check check (feature in ('ai_calling', 'call_summary', 'call_first', 'ready_reply', 'lesson_plan', 'remarks', 'complaints', 'bills', 'voice_call'));
alter table core.ai_job add constraint ai_job_feature_check check (feature in ('ai_calling', 'call_summary', 'call_first', 'ready_reply', 'voice_call'));
insert into core.ai_job (feature) values ('voice_call') on conflict do nothing;

-- For our server: is it on for this institution, has it a key, and is it one of our own test institutions. Null when it is off.
create function core.voice_state(p_school bigint) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('org', s.org_id, 'ready', exists (select 1 from core.ai_job j where j.feature = 'voice_call' and j.key_id is not null), 'test', a.name like '%(QA)')
    from public.school s join core.organisation o on o.id = s.org_id join core.institution_account a on a.id = o.account_id
    join core.ai_feature f on f.account_id = a.id and f.feature = 'voice_call' and f.is_on
   where s.id = p_school $$;
revoke all on function core.voice_state(bigint) from public, anon, authenticated;
grant execute on function core.voice_state(bigint) to service_role;
notify pgrst, 'reload schema';
