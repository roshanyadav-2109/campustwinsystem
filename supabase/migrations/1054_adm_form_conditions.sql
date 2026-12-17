-- Eternity Admissions (1054): "show this question only if ..." in the application form builder. A question, a section heading (and every
-- question under it) or a document of the form can be shown only when an earlier answer matches (is, is not, is one of, is not one of,
-- more than, less than, is filled, is empty), and a question can be needed only when another answer matches. Earlier answers are the
-- form's own questions or the standard fields (programme code of the first choice, category, gender, disability, home state, marks %,
-- last exam, entrance exam, hostel). Checked again here when the form is saved or sent: hidden questions are never needed and their
-- answers are dropped. The same check (adm._form_answers) is used by every way an application comes in (portal, partners).
-- Needs 1042, 1044. Idempotent. Self-test: scripts/test-1054.sql.
begin;

-- c: {key, op: eq|neq|in|not_in|gt|lt|filled|empty, value}; ctx: {key: text}
create or replace function adm._cond_ok(c jsonb, ctx jsonb) returns boolean language sql immutable as $$
  select case when c is null or jsonb_typeof(c) <> 'object' or coalesce(c ->> 'key', '') = '' then true else
    (with v as (select lower(btrim(coalesce(ctx ->> (c ->> 'key'), ''))) x, lower(btrim(coalesce(c ->> 'value', ''))) y)
     select case c ->> 'op'
       when 'eq' then v.x = v.y
       when 'neq' then v.x <> v.y
       when 'in' then v.x = any (select btrim(z) from unnest(string_to_array(v.y, ',')) z)
       when 'not_in' then v.x <> '' and not (v.x = any (select btrim(z) from unnest(string_to_array(v.y, ',')) z))
       when 'gt' then v.x ~ '^-?[0-9]+(\.[0-9]+)?$' and v.y ~ '^-?[0-9]+(\.[0-9]+)?$' and v.x::numeric > v.y::numeric
       when 'lt' then v.x ~ '^-?[0-9]+(\.[0-9]+)?$' and v.y ~ '^-?[0-9]+(\.[0-9]+)?$' and v.x::numeric < v.y::numeric
       when 'filled' then v.x <> ''
       when 'empty' then v.x = ''
       else true end from v) end
$$;

-- the standard fields as the conditions read them, from a portal save (p) or an application
create or replace function adm._std_ctx(p_org uuid, p jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'programme', (select code from adm.programme where id = nullif(p ->> 'programme1_id', '')::bigint and org_id = p_org),
    'category', p ->> 'category', 'gender', p ->> 'gender', 'pwd', case when coalesce((p ->> 'pwd')::boolean, false) then 'yes' else 'no' end,
    'domicile_state', p ->> 'domicile_state', 'last_exam_pct', p ->> 'last_exam_pct', 'last_exam', p ->> 'last_exam', 'entrance_exam', p ->> 'entrance_exam',
    'wants_hostel', case when coalesce((p ->> 'wants_hostel')::boolean, false) then 'yes' else 'no' end))
$$;

create or replace function adm._app_ctx(p_app bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(a.answers, '{}'::jsonb) || adm._std_ctx(a.org_id, jsonb_build_object('programme1_id', a.programme1_id, 'category', a.category, 'gender', a.gender, 'pwd', a.pwd,
           'domicile_state', a.domicile_state, 'last_exam_pct', a.last_exam_pct, 'last_exam', a.last_exam, 'entrance_exam', a.entrance_exam, 'wants_hostel', a.wants_hostel))
    from adm.application a where a.id = p_app
$$;

-- The form's own answers: questions in order, a section heading hides or shows everything under it; hidden ones are dropped and never
-- needed. Returns {answers, missing[], hidden[]}.
create or replace function adm._form_answers(p_fields jsonb, p_std jsonb, p_raw jsonb, p_submit boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q jsonb; ctx jsonb := coalesce(p_std, '{}'::jsonb); v_ans jsonb := '{}'::jsonb; v_missing text[] := '{}'; v_hidden text[] := '{}'; sec_on boolean := true; vis boolean; v text;
begin
  for q in select * from jsonb_array_elements(coalesce(p_fields, '[]'::jsonb)) loop
    if q ->> 'type' = 'section' then
      sec_on := adm._cond_ok(q -> 'show_if', ctx);
      continue;
    end if;
    vis := sec_on and adm._cond_ok(q -> 'show_if', ctx);
    if not vis then v_hidden := v_hidden || (q ->> 'key'); continue; end if;
    v := left(coalesce(p_raw ->> (q ->> 'key'), ''), 2000);
    if v <> '' then
      v_ans := v_ans || jsonb_build_object(q ->> 'key', v);
      ctx := ctx || jsonb_build_object(q ->> 'key', v);
    elsif p_submit and (coalesce((q ->> 'required')::boolean, false) or (q -> 'required_if' is not null and adm._cond_ok(q -> 'required_if', ctx))) then
      v_missing := v_missing || (q ->> 'label');
    end if;
  end loop;
  return jsonb_build_object('answers', v_ans, 'missing', to_jsonb(v_missing), 'hidden', to_jsonb(v_hidden));
end $$;

-- save_form learns section headings and conditions (keys must be earlier questions or standard fields; known operators)
create or replace function adm.save_form(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p ->> 'id', '')::bigint; v_cycle bigint := adm._current_cycle(p_org); f jsonb; v_keys text[] := '{}'; v_progs bigint[]; c jsonb; k text;
        v_std text[] := array['programme', 'category', 'gender', 'pwd', 'domicile_state', 'last_exam_pct', 'last_exam', 'entrance_exam', 'wants_hostel'];
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes application forms'; end if;
  if v_cycle is null then raise exception 'Set the current admission cycle in Settings first'; end if;
  if jsonb_typeof(coalesce(p -> 'fields', '[]')) <> 'array' or jsonb_typeof(coalesce(p -> 'documents', '[]')) <> 'array' then raise exception 'Fields must be a list'; end if;
  for f in select * from jsonb_array_elements(coalesce(p -> 'fields', '[]')) loop
    if coalesce(f ->> 'key', '') !~ '^[a-z][a-z0-9_]{0,39}$' then raise exception 'A question has no valid key'; end if;
    if f ->> 'key' = any (v_keys) or f ->> 'key' = any (v_std) then raise exception 'Two questions have the key %', f ->> 'key'; end if;
    if char_length(btrim(coalesce(f ->> 'label', ''))) not between 2 and 200 then raise exception 'Every question needs a label'; end if;
    if coalesce(f ->> 'type', '') not in ('text', 'textarea', 'number', 'date', 'select', 'yesno', 'section') then raise exception 'Unknown question type %', f ->> 'type'; end if;
    if f ->> 'type' = 'select' and coalesce(jsonb_array_length(f -> 'options'), 0) < 2 then raise exception 'A choice question needs at least two options'; end if;
    foreach k in array array['show_if', 'required_if'] loop
      c := f -> k;
      if c is null or c = 'null'::jsonb then continue; end if;
      if jsonb_typeof(c) <> 'object' or coalesce(c ->> 'op', '') not in ('eq', 'neq', 'in', 'not_in', 'gt', 'lt', 'filled', 'empty') then raise exception 'The condition on "%" is not complete', f ->> 'label'; end if;
      if not (c ->> 'key' = any (v_keys) or c ->> 'key' = any (v_std)) then raise exception 'The condition on "%" must use an earlier question', f ->> 'label'; end if;
      if c ->> 'op' in ('gt', 'lt') and coalesce(c ->> 'value', '') !~ '^-?[0-9]+(\.[0-9]+)?$' then raise exception 'The condition on "%" needs a number', f ->> 'label'; end if;
    end loop;
    v_keys := v_keys || (f ->> 'key');
  end loop;
  for f in select * from jsonb_array_elements(coalesce(p -> 'documents', '[]')) loop
    c := f -> 'show_if';
    if c is not null and c <> 'null'::jsonb and (jsonb_typeof(c) <> 'object' or not (c ->> 'key' = any (v_keys) or c ->> 'key' = any (v_std))
        or coalesce(c ->> 'op', '') not in ('eq', 'neq', 'in', 'not_in', 'gt', 'lt', 'filled', 'empty')) then
      raise exception 'The condition on the document "%" is not complete', f ->> 'label';
    end if;
  end loop;
  select coalesce(array_agg(distinct x::bigint), '{}') into v_progs from jsonb_array_elements_text(coalesce(p -> 'programme_ids', '[]')) x;
  if exists (select 1 from unnest(v_progs) x where not exists (select 1 from adm.programme where id = x and org_id = p_org)) then raise exception 'Unknown programme'; end if;
  if v_id is null then
    insert into adm.form (org_id, cycle_id, name, programme_ids, instructions, fields, documents, fee, opens_on, closes_on, is_open)
    values (p_org, v_cycle, btrim(p ->> 'name'), v_progs, nullif(btrim(p ->> 'instructions'), ''), coalesce(p -> 'fields', '[]'), coalesce(p -> 'documents', '[]'),
            nullif(p ->> 'fee', '')::int, nullif(p ->> 'opens_on', '')::date, nullif(p ->> 'closes_on', '')::date, coalesce((p ->> 'is_open')::boolean, false))
    returning id into v_id;
  else
    update adm.form set name = btrim(p ->> 'name'), programme_ids = v_progs, instructions = nullif(btrim(p ->> 'instructions'), ''),
           fields = coalesce(p -> 'fields', '[]'), documents = coalesce(p -> 'documents', '[]'), fee = nullif(p ->> 'fee', '')::int,
           opens_on = nullif(p ->> 'opens_on', '')::date, closes_on = nullif(p ->> 'closes_on', '')::date, is_open = coalesce((p ->> 'is_open')::boolean, false)
     where id = v_id and org_id = p_org;
    if not found then raise exception 'Unknown form'; end if;
  end if;
  return v_id;
end $$;

-- portal_save: the answers loop becomes adm._form_answers (text patch, anchor found exactly once)
do $p$
declare d text := replace(pg_get_functiondef('adm.portal_save(text,text,bigint,jsonb,boolean)'::regprocedure), E'\r', '');
        f text := E'  for q in select * from jsonb_array_elements(f.fields) loop\n    if coalesce(p -> ''answers'' ->> (q ->> ''key''), '''') <> '''' then\n      v_ans := v_ans || jsonb_build_object(q ->> ''key'', left(p -> ''answers'' ->> (q ->> ''key''), 2000));\n    elsif p_submit and coalesce((q ->> ''required'')::boolean, false) then\n      v_missing := v_missing || (q ->> ''label'');\n    end if;\n  end loop;\n';
        r text := E'  -- 1054: conditions (hidden questions dropped, never needed)\n  q := adm._form_answers(f.fields, adm._std_ctx(s.org_id, p), coalesce(p -> ''answers'', ''{}''::jsonb), p_submit);\n  v_ans := q -> ''answers'';\n  select coalesce(array_agg(x), ''{}'') into v_missing from jsonb_array_elements_text(q -> ''missing'') x;\n';
        n int;
begin
  if position('adm._form_answers' in d) > 0 then return; end if;
  n := (length(d) - length(replace(d, f, ''))) / length(f);
  if n <> 1 then raise exception 'patch anchor for adm.portal_save found % times', n; end if;
  execute replace(d, f, r);
end $p$;

-- the document checklist: a form document with a condition is asked only when it matches the application
do $p$
declare d text := replace(pg_get_functiondef('adm._checklist(bigint)'::regprocedure), E'\r', '');
        f text := E'     where coalesce(d ->> ''kind'', '''') ~ ''^[a-z][a-z0-9_]{0,39}$''\n';
        r text := E'     where coalesce(d ->> ''kind'', '''') ~ ''^[a-z][a-z0-9_]{0,39}$'' and adm._cond_ok(d -> ''show_if'', adm._app_ctx(a.id))\n';
        n int;
begin
  if position('adm._cond_ok' in d) > 0 then return; end if;
  n := (length(d) - length(replace(d, f, ''))) / length(f);
  if n <> 1 then raise exception 'patch anchor for adm._checklist found % times', n; end if;
  execute replace(d, f, r);
end $p$;

-- which form questions are hidden for one application (the office's application page shows only what the applicant saw)
create or replace function adm.app_hidden_keys(p_org uuid, p_app bigint) returns text[]
language sql stable security definer set search_path = '' as $$
  select array(select jsonb_array_elements_text(adm._form_answers(f.fields, adm._app_ctx(a.id), coalesce(a.answers, '{}'::jsonb), false) -> 'hidden'))
    from adm.application a join adm.form f on f.id = a.form_id where a.id = p_app and a.org_id = p_org and adm._app_ok(p_org, a.id)
$$;

revoke execute on all functions in schema adm from public, anon;
revoke execute on function adm._std_ctx(uuid, jsonb), adm._app_ctx(bigint), adm._form_answers(jsonb, jsonb, jsonb, boolean) from authenticated;
grant execute on function adm._cond_ok(jsonb, jsonb), adm.save_form(uuid, jsonb), adm.app_hidden_keys(uuid, bigint) to authenticated, service_role;
grant execute on function adm._form_answers(jsonb, jsonb, jsonb, boolean), adm._std_ctx(uuid, jsonb), adm._app_ctx(bigint) to service_role;

notify pgrst, 'reload schema';
commit;
