-- 0838: marks files (0836, 0837) kept 16 students to an object.
--
-- Measured on live (6 Dec 2026): R2 took about 25-30 writes a second for this bucket however many consumers wrote at once
-- (18 consumers: 3,834 files in 195 s; each write slowed from 0.1 s to 0.6 s as more ran). One file per student would make a
-- result day of 1 lakh students about an hour of waiting. Now the students whose ids share id / 16 are one object
-- (marks/v2/<block>.txt): one line per student, "<student id><tab><the file as 0836 builds it>". 16 times fewer writes:
-- about 1 lakh students in 4 minutes. The page reads the student's block (16 files, about 160 KB) and takes its own line.
--   result_blocks_build(b[])  each block's text (at most 50 blocks), and its checksum; the text only when it differs from the
--                             last written ('' = no student left in the block: the object is deleted)
--   result_blocks_done(j)     [{b, sum, d: [{s, since}]}]: the block written; clears those students' due rows (only if no
--                             newer change came meanwhile); returns, per school, the oldest change not yet in a file
-- Who is due, and the file of one student, are 0836's (unchanged). result_files_claim (0837) hands out the students; the
-- Worker groups them into blocks. 0836's per-student result_files_take, _build and _done stay for the self-tests.
-- Undo: data/migrations/revert/0838_revert.sql on the server (roll the jobs Worker back first).

create table if not exists app.result_block_sum (
  block bigint primary key,
  sum text not null,
  written_at timestamptz not null default now()
);
revoke all on app.result_block_sum from public, anon, authenticated;

-- The text of one block: the students on the books whose id / 16 is the block, in id order.
create or replace function app.result_block_text(p_block bigint) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(string_agg(st.id::text || E'\t' || app.result_file_body(st.id)::text, E'\n' order by st.id), '')
  from public.student st where st.id between p_block * 16 and p_block * 16 + 15;
$$;
revoke all on function app.result_block_text(bigint) from public, anon, authenticated;

create or replace function public.result_blocks_build(p_blocks bigint[]) returns jsonb
language plpgsql stable security definer set search_path = '' set statement_timeout = '25s' as $$
declare v jsonb;
begin
  if p_blocks is null or cardinality(p_blocks) > 50 then raise exception 'result_blocks_build: at most 50 blocks'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('b', b, 'sum', x.sum, 'built', now(),
           'text', case when x.sum is distinct from bs.sum then x.txt end)), '[]'::jsonb)
    into v
  from (select distinct unnest(p_blocks) b) q
  cross join lateral (select t as txt, md5(t) as sum from app.result_block_text(q.b) t) x
  left join app.result_block_sum bs on bs.block = q.b
  where q.b is not null;
  return v;
end $$;
revoke all on function public.result_blocks_build(bigint[]) from public, anon, authenticated;
grant execute on function public.result_blocks_build(bigint[]) to service_role;

create or replace function public.result_blocks_done(p_done jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  insert into app.result_block_sum (block, sum, written_at)
  select (x ->> 'b')::bigint, x ->> 'sum', now() from jsonb_array_elements(coalesce(p_done, '[]'::jsonb)) x where x ->> 'sum' is not null
  on conflict (block) do update set sum = excluded.sum, written_at = now();
  delete from app.result_file_due d
   using jsonb_array_elements(coalesce(p_done, '[]'::jsonb)) x, jsonb_array_elements(coalesce(x -> 'd', '[]'::jsonb)) i
   where d.student_id = (i ->> 's')::bigint and d.since = (i ->> 'since')::timestamptz and d.student_id / 16 = (x ->> 'b')::bigint;
  return public.result_files_pending();
end $$;
revoke all on function public.result_blocks_done(jsonb) from public, anon, authenticated;
grant execute on function public.result_blocks_done(jsonb) to service_role;

-- every block is written once more in the new form
select app.result_files_all();
