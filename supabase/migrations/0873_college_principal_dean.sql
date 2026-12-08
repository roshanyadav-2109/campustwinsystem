-- 0873 Colleges can give the Principal and Dean positions.
-- Principal (access type "head"): only the head or a Management person may give it, and nobody may give a position to themselves, so a
-- college with a principal and an office but no Management person could never record its Principal. Now the office or the principal
-- may give the Principal title to a person whose staff role already is "principal" (that role already carries the head's access, so
-- nothing is gained); any other person still needs the head or Management. app.may_give_head_to(staff) is that one exception.
-- Dean (access type "dean", scope "a faculty"): a Dean needs a faculty (academic unit) and a college has none. The first Dean of a
-- college that is not part of a university and has no faculties gets the college's single faculty (code MAIN, named after the
-- college); its departments without a faculty join it, so Dean steps (relaxations, leave) reach that Dean. The office can rename it or
-- add more faculties on the same screen. Nothing changes for universities or colleges that already have faculties.
-- Patched (each anchor found exactly once or the migration stops): public.assign_position. Self-test: scripts/test-0873.sql. Idempotent.
begin;

create function pg_temp._patch(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); n int;
begin
  if position(p_repl in d) > 0 then return; end if;
  n := (length(d) - length(replace(d, p_find, ''))) / length(p_find);
  if n <> 1 then raise exception 'patch anchor for % found % times', p_sig, n; end if;
  execute replace(d, p_find, p_repl);
end $$;

-- may the signed-in office / principal give the Principal (head) title to this person?
create or replace function app.may_give_head_to(p_staff bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.is_admin_scope(), false) and not coalesce(app.is_deputy_only(), false)
     and exists (select 1 from public.staff st where st.id = p_staff and st.school_id = public.current_school_id() and st.role::text = 'principal')
$$;
revoke all on function app.may_give_head_to(bigint) from public, anon;
grant execute on function app.may_give_head_to(bigint) to authenticated, service_role;

select pg_temp._patch('public.assign_position(bigint, bigint, bigint, bigint, bigint, date, date, boolean)',
  E'  if not app.may_allot_position(t.access_type) then raise exception ''%'', app.allot_refusal(t.access_type); end if;',
  E'  if not app.may_allot_position(t.access_type) and not (t.access_type = ''head'' and app.may_give_head_to(p_staff)) then raise exception ''%'', app.allot_refusal(t.access_type); end if;');
select pg_temp._patch('public.assign_position(bigint, bigint, bigint, bigint, bigint, date, date, boolean)',
  E'  if p_staff = app.my_staff_id() then raise exception ''Someone else must assign your own positions''; end if;',
  E'  if p_staff = app.my_staff_id() and not (t.access_type = ''head'' and app.may_give_head_to(p_staff)) then raise exception ''Someone else must assign your own positions''; end if;');
select pg_temp._patch('public.assign_position(bigint, bigint, bigint, bigint, bigint, date, date, boolean)',
  E'  if (t.scope_level = ''faculty'') <> (p_unit is not null) or ',
  E'  -- a college with no faculties: its first Dean gets the college''s one faculty (0873)\n'
  || E'  if t.scope_level = ''faculty'' and p_unit is null and (select university_id from public.school where id = v_school) is null\n'
  || E'     and not exists (select 1 from public.academic_unit where school_id = v_school) then\n'
  || E'    insert into public.academic_unit (school_id, code, name, kind)\n'
  || E'    select v_school, ''MAIN'', left(coalesce(nullif(btrim(s.short_name), ''''), s.name), 100), ''faculty'' from public.school s where s.id = v_school\n'
  || E'    returning id into p_unit;\n'
  || E'    update public.department set unit_id = p_unit where school_id = v_school and unit_id is null;\n'
  || E'  end if;\n'
  || E'  if (t.scope_level = ''faculty'') <> (p_unit is not null) or ');

-- the screen offers the Principal title to the office when a principal still has none
create or replace function app.head_title_open() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.is_admin_scope(), false) and not coalesce(app.is_deputy_only(), false)
     and exists (select 1 from public.staff st where st.school_id = public.current_school_id() and st.role::text = 'principal'
                  and not exists (select 1 from public.staff_position x join public.position_title t on t.id = x.title_id
                                   where x.staff_id = st.id and t.access_type = 'head'
                                     and (x.ends_on is null or x.ends_on >= (now() at time zone 'Asia/Kolkata')::date)))
$$;
revoke all on function app.head_title_open() from public, anon;
grant execute on function app.head_title_open() to authenticated, service_role;

select pg_temp._patch('public.my_setup_roles()',
  E'''head_titles'', app.may_allot_position(''head''),',
  E'''head_titles'', app.may_allot_position(''head'') or app.head_title_open(),');

notify pgrst, 'reload schema';
commit;
