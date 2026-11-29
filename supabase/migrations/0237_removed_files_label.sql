-- =============================================================================
-- 0237: files removed by the institution's delete rules are shown to people as
-- "Deleted by administrator" (the rule itself is not named on homework pages),
-- and the homework list can fetch removed files for many homework at once.
-- =============================================================================
alter table public.homework_file_removed alter column reason set default 'Deleted by administrator';
update public.homework_file_removed set reason = 'Deleted by administrator' where reason = 'Deleted by the retention rule';

-- Deleted files of several homework, for anyone who may see their files (same rules as homework_files_removed).
create or replace function public.homework_files_removed_many(p_ids bigint[], p_student bigint default null)
returns table (homework_id bigint, id bigint, student_id bigint, name text, kind text, size bigint, removed_at timestamptz, reason text)
language sql stable security definer set search_path = '' as $$
  select r.homework_id, r.id, r.student_id, r.name, r.kind, r.size, r.removed_at, r.reason
    from public.homework_file_removed r join public.homework h on h.id = r.homework_id
   where r.homework_id = any(p_ids) and r.school_id = public.current_school_id()
     and (p_student is null or r.student_id is null or r.student_id = p_student)
     and case app.homework_reader(h) when 'all' then true
           when 'own' then r.student_id is null or r.student_id in (select app.my_owned_students())
           else false end;
$$;
revoke all on function public.homework_files_removed_many(bigint[], bigint) from public, anon;
grant execute on function public.homework_files_removed_many(bigint[], bigint) to authenticated;
