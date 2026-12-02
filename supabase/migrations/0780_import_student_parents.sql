-- 0780: Student upload saves all parents in one database step (ease of use, lane B).
-- Before, the upload wrote each parent with its own request (one or two per row), so a big list
-- could stop part way on the hosting limits. Same rules as before: SECURITY INVOKER, so the
-- caller's row rules (RLS) still decide who may write; blank cells never wipe saved values;
-- the student's primary parent is updated, or a new primary parent is added.
begin;

create or replace function public.import_student_parents(p_rows jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_updated int := 0;
  v_added int := 0;
  v_gid bigint;
  r record;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'There are no parents to save.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_rows) > 2000 then
    raise exception 'Please upload at most 2000 students at a time.' using errcode = 'P0001';
  end if;

  -- 1. students who already have a parent: update their primary (or first) parent
  with src as (
    select distinct on ((x->>'student_id')::bigint)
           (x->>'student_id')::bigint as student_id,
           nullif(btrim(x->>'full_name'), '') as full_name,
           nullif(btrim(x->>'relation'), '') as relation,
           nullif(btrim(x->>'phone'), '') as phone,
           lower(nullif(btrim(x->>'email'), '')) as email
      from jsonb_array_elements(p_rows) x
     where (x->>'student_id') ~ '^\d+$'
  ), mine as (
    select s.* from src s join public.student st on st.id = s.student_id where s.full_name is not null
  ), link as (
    select distinct on (gs.student_id) gs.student_id, gs.guardian_id
      from public.guardian_student gs join mine m on m.student_id = gs.student_id
     order by gs.student_id, gs.is_primary desc, gs.guardian_id
  ), upd as (
    update public.guardian g
       set full_name = m.full_name,
           relation = coalesce(m.relation, g.relation),
           phone = coalesce(m.phone, g.phone),
           email = coalesce(m.email, g.email)
      from mine m join link l on l.student_id = m.student_id
     where g.id = l.guardian_id
    returning g.id
  )
  select count(*) into v_updated from upd;

  -- 2. students with no parent yet: add one and link it as the primary parent
  for r in
    select distinct on (s.student_id) s.*
      from (
        select (x->>'student_id')::bigint as student_id,
               nullif(btrim(x->>'full_name'), '') as full_name,
               nullif(btrim(x->>'relation'), '') as relation,
               nullif(btrim(x->>'phone'), '') as phone,
               lower(nullif(btrim(x->>'email'), '')) as email
          from jsonb_array_elements(p_rows) x
         where (x->>'student_id') ~ '^\d+$'
      ) s
      join public.student st on st.id = s.student_id
     where s.full_name is not null
       and not exists (select 1 from public.guardian_student gs where gs.student_id = s.student_id)
     order by s.student_id
  loop
    insert into public.guardian (full_name, relation, phone, email)
    values (r.full_name, r.relation, r.phone, r.email)
    returning id into v_gid;
    insert into public.guardian_student (guardian_id, student_id, is_primary)
    values (v_gid, r.student_id, true);
    v_added := v_added + 1;
  end loop;

  return jsonb_build_object('updated', v_updated, 'added', v_added);
end
$$;

revoke all on function public.import_student_parents(jsonb) from public, anon;
grant execute on function public.import_student_parents(jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
