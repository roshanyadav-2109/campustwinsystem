-- 0837: marks files (0836) built by many queue consumers at once, not by the relay alone.
--
-- 0836's first fill wrote 3,834 files in 8 minutes (about 480 a minute): the relay built and wrote 200 at a time, one batch
-- after another. On a result day of 1 lakh students that is hours. Now the relay only claims due students (ids, marked taken
-- here) and puts them on the queue eternity-files, 100 to a message; up to 8 consumers at once build their 100 here (about
-- 175 ms of database time), write them to R2 and report them done. About 1 lakh files in 8 minutes, at about 0.4 of a
-- processor on the database.
--   result_files_claim(n)   up to n due students, marked taken (skip-locked; a taken row not reported in 10 minutes goes back)
--   result_files_build(j)   the files of the given students ([{s, since}], at most 500): as result_files_take gave them
--   result_files_take(n)    stays: the two in one call
-- Undo: data/migrations/revert/0837_revert.sql on the server (take as in 0836; the relay then writes the files itself again,
-- after the Worker is rolled back).

create or replace function public.result_files_claim(p_limit int default 1000) returns jsonb
language sql security definer set search_path = '' set statement_timeout = '20s' as $$
  with picked as (
    select d.student_id from app.result_file_due d
    where d.taken_at is null or d.taken_at < now() - interval '10 minutes'
    order by d.since limit greatest(1, least(coalesce(p_limit, 1000), 5000))
    for update skip locked),
  upd as (
    update app.result_file_due d set taken_at = now() from picked p where d.student_id = p.student_id
    returning d.student_id, d.since)
  select coalesce(jsonb_agg(jsonb_build_object('s', student_id, 'since', since) order by since), '[]'::jsonb) from upd;
$$;
revoke all on function public.result_files_claim(int) from public, anon, authenticated;
grant execute on function public.result_files_claim(int) to service_role;

create or replace function public.result_files_build(p_items jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' set statement_timeout = '25s' as $$
declare v jsonb;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 500 then
    raise exception 'result_files_build: an array of at most 500 students';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('s', i.s, 'since', i.since, 'sum', x.sum,
           'body', case when x.sum is not null and x.sum is distinct from fs.sum then x.body || jsonb_build_object('built', now()) end)), '[]'::jsonb)
    into v
  from jsonb_to_recordset(p_items) as i(s bigint, since timestamptz)
  cross join lateral (select b as body, md5(b::text) as sum from app.result_file_body(i.s) b) x
  left join app.result_file_sum fs on fs.student_id = i.s
  where i.s is not null and i.since is not null;
  return v;
end $$;
revoke all on function public.result_files_build(jsonb) from public, anon, authenticated;
grant execute on function public.result_files_build(jsonb) to service_role;

create or replace function public.result_files_take(p_limit int default 100) returns jsonb
language sql security definer set search_path = '' set statement_timeout = '20s' as $$
  select public.result_files_build(public.result_files_claim(least(greatest(1, coalesce(p_limit, 100)), 500)));
$$;
revoke all on function public.result_files_take(int) from public, anon, authenticated;
grant execute on function public.result_files_take(int) to service_role;
