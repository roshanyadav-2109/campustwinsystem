-- 0931: archiving a closed institution (owner, 10 Dec 2026). Applied with migrate.sh --as-admin: the purge and the restore
-- switch session_replication_role to replica (no triggers, no foreign-key checks while a whole institution's rows leave or
-- come back), which only a superuser may do, so these functions belong to supabase_admin; and the event trigger that puts
-- the 0930 guard on every new table needs a superuser too. Only postgres / supabase_admin may run them (the server's
-- archive job, deploy/eternity-db/archive/archive.sh); no app role can.
--
-- How the rows of a closure are found (core._arch_prepare, in the caller's session):
--   1. every table's own rows: core.closure_pred (all tenant keys in the scope);
--   2. rows of tables WITHOUT a tenant key that point (foreign key) at picked rows, and rows of other institutions that
--      point at picked rows through an ON DELETE CASCADE key: picked too, repeated until nothing new is found;
--   3. rows of other institutions that point at picked rows through ON DELETE SET NULL / SET DEFAULT: their pointer is
--      saved ('patch') and cleared on purge, put back on restore; a login's profile kept because the person still belongs
--      to another school is moved to that membership the same way ('rehome');
--   4. any other pointer from outside (NO ACTION / RESTRICT) BLOCKS the archive: listed, nothing is done.
-- The four root rows (school, university, organisation, account) are copied but stay in live as tombstones with status
-- 'archived': names and addresses stay reserved, other institutions' references to them stay valid, and the foreign keys
-- that refuse a direct delete of a school stay as they are.
-- Every copy is checked: per table, row count and a checksum (sum of hashtextextended of each row's JSON) on both sides,
-- and the purge recomputes them on live inside its own transaction before it deletes anything.

create table if not exists app.archive_inbox (
  batch uuid not null, ord int not null, tbl text not null, kind text not null, data jsonb not null
);
alter table app.archive_inbox set unlogged;
create index if not exists archive_inbox_batch on app.archive_inbox (batch, tbl);
revoke all on app.archive_inbox from public, anon, authenticated, service_role;
grant all on app.archive_inbox to postgres;

create or replace function core._arch_sel(p_rel regclass, p_pred text) returns text language sql immutable as $$
  select '((' || coalesce(p_pred, 'false') || ') or (t.tableoid, t.ctid) in (select e.toid, e.rid from pg_temp._arch_extra e where e.rel = '
         || quote_literal(p_rel::text) || '::regclass))'
$$;

create or replace function core._arch_prepare(p_closure bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c core.closure; f record; t record; v_n bigint; v_added bigint; v_round int := 0; v_pk text[]; v_sql text;
  v_msg text := current_setting('client_min_messages'); v_s bigint[];
begin
  select * into c from core.closure where id = p_closure;
  if not found then raise exception 'closure % not found', p_closure; end if;
  v_s := array(select jsonb_array_elements_text(c.scope -> 'schools')::bigint);
  perform set_config('client_min_messages', 'warning', true);
  drop table if exists pg_temp._arch_tbl, pg_temp._arch_extra, pg_temp._arch_patch, pg_temp._arch_block, pg_temp._arch_fk;
  perform set_config('client_min_messages', v_msg, true);
  create temp table _arch_tbl (rel regclass primary key, pred text, root boolean, haskey boolean, n bigint not null default 0,
                               dirty boolean not null default false, ord int not null default 0);
  create temp table _arch_extra (rel regclass, toid oid, rid tid, primary key (rel, toid, rid));
  create temp table _arch_patch (rel regclass, con text, pk jsonb, orig jsonb, new jsonb);
  create temp table _arch_block (rel regclass, con text, n bigint);
  insert into pg_temp._arch_tbl (rel, pred, root, haskey)
    select x, core.closure_pred(x, c.scope),
           x in ('public.school'::regclass, 'public.university'::regclass, 'core.organisation'::regclass, 'core.institution_account'::regclass),
           core.closure_pred(x, c.scope) is not null
    from core.closure_tables() x;
  create temp table _arch_fk as
    select con.conname::text as con, con.conrelid::regclass as child, con.confrelid::regclass as parent, con.confdeltype as del,
      array(select a.attname::text from unnest(con.conkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.n order by k.o) as ccols,
      array(select a.attname::text from unnest(con.confkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = con.confrelid and a.attnum = k.n order by k.o) as pcols
    from pg_constraint con
    where con.contype = 'f' and con.conparentid = 0
      and con.conrelid in (select rel from pg_temp._arch_tbl)
      and con.confrelid in (select rel from pg_temp._arch_tbl where not root);

  for t in select * from pg_temp._arch_tbl where pred is not null loop
    execute format('select count(*) from %s t where %s', t.rel, t.pred) into v_n;
    update pg_temp._arch_tbl set n = v_n, dirty = v_n > 0 where rel = t.rel;
  end loop;

  -- 2. follow the foreign keys until nothing new is picked
  loop
    v_round := v_round + 1;
    create temp table if not exists _arch_dirty (rel regclass primary key);
    truncate pg_temp._arch_dirty;
    insert into pg_temp._arch_dirty select rel from pg_temp._arch_tbl where dirty;
    update pg_temp._arch_tbl set dirty = false;
    v_added := 0;
    for f in select k.*, ct.pred as cpred, ct.haskey as chaskey, pt.pred as ppred
             from pg_temp._arch_fk k join pg_temp._arch_tbl ct on ct.rel = k.child join pg_temp._arch_tbl pt on pt.rel = k.parent
             where k.parent in (select rel from pg_temp._arch_dirty) and (not ct.haskey or k.del = 'c') loop
      v_sql := format('insert into pg_temp._arch_extra select %L::regclass, t.tableoid, t.ctid from %s t where (%s) in (select %s from %s t where %s) and not %s on conflict do nothing',
        f.child::text, f.child,
        array_to_string(array(select 't.' || quote_ident(x) from unnest(f.ccols) x), ', '),
        array_to_string(array(select 't.' || quote_ident(x) from unnest(f.pcols) x), ', '),
        f.parent, core._arch_sel(f.parent, f.ppred), core._arch_sel(f.child, f.cpred));
      execute v_sql;
      get diagnostics v_n = row_count;
      if v_n > 0 then
        update pg_temp._arch_tbl set n = n + v_n, dirty = true where rel = f.child;
        v_added := v_added + v_n;
      end if;
    end loop;
    exit when v_added = 0 or v_round >= 50;
  end loop;
  drop table pg_temp._arch_dirty;

  -- 3 and 4. pointers from other institutions' rows into the picked rows
  for f in select k.*, ct.pred as cpred, pt.pred as ppred from pg_temp._arch_fk k
           join pg_temp._arch_tbl ct on ct.rel = k.child join pg_temp._arch_tbl pt on pt.rel = k.parent
           where ct.haskey and k.del <> 'c' and pt.n > 0 loop
    v_sql := format('from %s t where (%s) in (select %s from %s t where %s) and not %s', f.child,
        array_to_string(array(select 't.' || quote_ident(x) from unnest(f.ccols) x), ', '),
        array_to_string(array(select 't.' || quote_ident(x) from unnest(f.pcols) x), ', '),
        f.parent, core._arch_sel(f.parent, f.ppred), core._arch_sel(f.child, f.cpred));
    execute 'select count(*) ' || v_sql into v_n;
    continue when v_n = 0;
    select array(select a.attname::text from pg_constraint p cross join lateral unnest(p.conkey) with ordinality k(n, o)
                 join pg_attribute a on a.attrelid = p.conrelid and a.attnum = k.n where p.conrelid = f.child and p.contype = 'p' order by k.o)
      into v_pk;
    if f.del in ('n', 'd') and cardinality(v_pk) > 0 then
      execute format('insert into pg_temp._arch_patch select %L::regclass, %L, jsonb_build_object(%s), jsonb_build_object(%s) ',
          f.child::text, f.con,
          array_to_string(array(select quote_literal(x) || ', t.' || quote_ident(x) from unnest(v_pk) x), ', '),
          array_to_string(array(select quote_literal(x) || ', t.' || quote_ident(x) from unnest(f.ccols) x), ', ')) || v_sql;
    else
      insert into pg_temp._arch_block values (f.child, f.con, v_n);
    end if;
  end loop;

  -- profiles kept for people who still belong to another school: moved home to that membership (back on restore)
  delete from pg_temp._arch_patch where rel = 'public.profile'::regclass;
  insert into pg_temp._arch_patch (rel, con, pk, orig, new)
    select 'public.profile'::regclass, 'rehome', jsonb_build_object('id', p.id),
      jsonb_build_object('school_id', p.school_id, 'role', p.role, 'staff_id', p.staff_id, 'guardian_id', p.guardian_id,
                         'student_id', p.student_id, 'active_campus_id', p.active_campus_id),
      jsonb_build_object('school_id', m.school_id, 'role', m.role, 'staff_id', m.staff_id, 'guardian_id', m.guardian_id,
                         'student_id', m.student_id, 'active_campus_id', null)
    from public.profile p
    cross join lateral (select * from public.person_membership m where m.user_id = p.id and not (m.school_id = any(v_s))
                        order by case m.role when 'staff' then 0 when 'guardian' then 1 else 2 end, m.id limit 1) m
    where (p.school_id = any(v_s) or p.active_campus_id = any(v_s)
           or p.staff_id in (select x.id from public.staff x where x.school_id = any(v_s))
           or p.guardian_id in (select x.id from public.guardian x where x.school_id = any(v_s))
           or p.student_id in (select x.id from public.student x where x.school_id = any(v_s)));

  -- dependency order (parents first): a table sits one level below each table it points at
  for v_round in 1 .. 40 loop
    update pg_temp._arch_tbl c2 set ord = x.lvl
      from (select k.child, max(p.ord) + 1 as lvl from pg_temp._arch_fk k join pg_temp._arch_tbl p on p.rel = k.parent
            where k.child <> k.parent group by k.child) x
     where c2.rel = x.child and c2.ord < x.lvl and x.lvl <= 60;
    exit when not found;
  end loop;

  return jsonb_build_object('tables', (select count(*) from pg_temp._arch_tbl where n > 0),
    'rows', (select coalesce(sum(n), 0) from pg_temp._arch_tbl),
    'patches', (select count(*) from pg_temp._arch_patch),
    'blocks', (select coalesce(jsonb_agg(jsonb_build_object('table', rel::text, 'key', con, 'rows', n)), '[]') from pg_temp._arch_block));
end $$;

-- every row of the closure as JSON (copy order), and the saved pointers; refuses while anything blocks
create or replace function core.archive_rows(p_closure bigint, p_batch uuid)
returns table (batch uuid, ord int, tbl text, kind text, data jsonb)
language plpgsql security definer set search_path = '' as $$
declare t record; v_plan jsonb;
begin
  v_plan := core._arch_prepare(p_closure);
  if jsonb_array_length(v_plan -> 'blocks') > 0 then
    raise exception 'archive blocked by rows of other institutions: %', v_plan -> 'blocks';
  end if;
  for t in select * from pg_temp._arch_tbl where n > 0 order by ord, rel::text loop
    return query execute format('select %L::uuid, %s, %L, %L, to_jsonb(t) from %s t where %s',
      p_batch, t.ord, t.rel::text, case when t.root then 'root' else 'row' end, t.rel, core._arch_sel(t.rel, t.pred));
  end loop;
  return query select p_batch, 1000, p.rel::text, 'patch'::text, jsonb_build_object('con', p.con, 'pk', p.pk, 'orig', p.orig, 'new', p.new)
    from pg_temp._arch_patch p;
end $$;

-- per table and kind: rows and checksum (the same sums archive.sh computes on the archive side)
create or replace function core.archive_manifest(p_closure bigint) returns jsonb
language sql security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(x.tbl || '|' || x.kind, jsonb_build_array(x.n, x.sum)), '{}')
  from (select r.tbl, r.kind, count(*) as n, sum(hashtextextended(r.data::text, 0))::text as sum
        from core.archive_rows(p_closure, null) r group by 1, 2) x
$$;

create or replace function core.archive_plan(p_closure bigint) returns jsonb
language sql security definer set search_path = '' as $$ select core._arch_prepare(p_closure) $$;

create or replace function core.archive_due() returns setof bigint
language sql stable security definer set search_path = '' as $$
  select id from core.closure where status = 'closed' and not legal_hold and archive_after <= now() order by archive_after
$$;

-- the job takes a closure: never before its grace has ended (a forced start is accepted only where no scheduled job runs,
-- i.e. on the sandbox), never on legal hold, never while anything blocks
create or replace function core.archive_begin(p_closure bigint, p_batch uuid, p_force boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c core.closure; v_plan jsonb;
begin
  select * into c from core.closure where id = p_closure for update;
  if not found or c.status <> 'closed' then return jsonb_build_object('error', 'not a closed institution'); end if;
  if c.legal_hold then return jsonb_build_object('error', 'on legal hold'); end if;
  if c.archive_after > now() then
    if not p_force then return jsonb_build_object('error', 'grace has not ended'); end if;
    if exists (select 1 from cron.job where active) then return jsonb_build_object('error', 'forcing is for the sandbox only'); end if;
  end if;
  v_plan := core._arch_prepare(p_closure);
  if jsonb_array_length(v_plan -> 'blocks') > 0 then
    update core.closure set last_error = 'blocked: ' || (v_plan -> 'blocks')::text, updated_at = now() where id = p_closure;
    perform core.closure_log(p_closure, 'archive_blocked', 'archive job', v_plan);
    return jsonb_build_object('error', 'blocked', 'plan', v_plan);
  end if;
  update core.closure set status = 'archiving', archive_batch = p_batch, last_error = null, updated_at = now() where id = p_closure;
  perform core.closure_log(p_closure, 'archive_started', 'archive job', v_plan || jsonb_build_object('batch', p_batch, 'forced', p_force and c.archive_after > now()));
  return jsonb_build_object('ok', true, 'plan', v_plan);
end $$;

create or replace function core.archive_fail(p_closure bigint, p_error text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update core.closure set status = case when status = 'archiving' then 'closed' when status = 'restoring' then 'archived' else status end,
         last_error = left(p_error, 2000), updated_at = now() where id = p_closure;
  perform core.closure_log(p_closure, 'archive_step_failed', 'archive job', jsonb_build_object('error', left(p_error, 2000)));
end $$;

create or replace function core.archive_copied(p_closure bigint, p_detail jsonb) returns void
language sql security definer set search_path = '' as $$
  select core.closure_log(p_closure, 'archive_copied', 'archive job', p_detail)
$$;

-- delete the closure's rows from live, in one transaction, only if they are still exactly what the archive holds
create or replace function core.archive_purge(p_closure bigint, p_batch uuid, p_manifest jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c core.closure; v_live jsonb; t record; p record; v_n bigint; v_total bigint := 0; v_set text; v_where text;
begin
  select * into c from core.closure where id = p_closure for update;
  if not found or c.status <> 'archiving' or c.archive_batch is distinct from p_batch then
    raise exception 'closure % is not being archived as batch %', p_closure, p_batch;
  end if;
  v_live := core.archive_manifest(p_closure);           -- also leaves the picked rows in pg_temp._arch_*
  if v_live is distinct from p_manifest then
    raise exception 'live no longer matches the archive (rows or checksums differ): nothing deleted';
  end if;
  perform set_config('session_replication_role', 'replica', true);
  perform set_config('core.closure_bypass', 'on', true);
  -- other institutions' pointers saved in the archive: cleared
  for p in select * from pg_temp._arch_patch loop
    select string_agg(format('%I = n.%I', k, k), ', ') into v_set from jsonb_object_keys(p.orig) k;
    select string_agg(format('t.%I = r.%I', k, k), ' and ') into v_where from jsonb_object_keys(p.pk) k;
    execute format('update %s t set %s from jsonb_populate_record(null::%s, $1) r, jsonb_populate_record(null::%s, $2) n where %s',
      p.rel, v_set, p.rel, p.rel, v_where) using p.pk, coalesce(p.new, '{}'::jsonb);
  end loop;
  -- children first
  for t in select * from pg_temp._arch_tbl where n > 0 and not root order by ord desc, rel::text desc loop
    execute format('delete from %s t where %s', t.rel, core._arch_sel(t.rel, t.pred));
    get diagnostics v_n = row_count;
    if v_n <> t.n then raise exception 'deleted % rows from %, expected %: nothing deleted', v_n, t.rel, t.n; end if;
    v_total := v_total + v_n;
  end loop;
  -- the roots stay, as tombstones
  update public.school set status = 'archived' where id in (select jsonb_array_elements_text(c.scope -> 'schools')::bigint);
  update public.university set status = 'archived' where id in (select jsonb_array_elements_text(c.scope -> 'universities')::bigint);
  update core.organisation set status = 'archived' where id in (select jsonb_array_elements_text(c.scope -> 'orgs')::uuid);
  update core.institution_account set status = 'archived' where id in (select jsonb_array_elements_text(c.scope -> 'accounts')::uuid);
  perform set_config('session_replication_role', 'origin', true);
  perform set_config('core.closure_bypass', 'off', true);
  update core.closure set status = 'archived', archived_at = now(), archive_rows = v_total, last_error = null, updated_at = now() where id = p_closure;
  perform core.closure_log(p_closure, 'archived', 'archive job', jsonb_build_object('batch', p_batch, 'rows_deleted', v_total,
    'patches', (select count(*) from pg_temp._arch_patch)));
  return jsonb_build_object('ok', true, 'rows', v_total);
end $$;

-- bring it back: the archive job loads the batch into app.archive_inbox first; everything goes in with its own ids, in one
-- transaction, and is checked against the archive's manifest before the institution opens again
create or replace function core.archive_restore(p_closure bigint, p_batch uuid, p_manifest jsonb, p_by text default 'archive job')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c core.closure; t record; p record; v_cols text; v_n bigint; v_total bigint := 0; v_live jsonb; v_want jsonb; v_set text; v_where text;
begin
  select * into c from core.closure where id = p_closure for update;
  if not found or c.status not in ('archived', 'restoring') or c.archive_batch is distinct from p_batch then
    raise exception 'closure % is not archived as batch %', p_closure, p_batch;
  end if;
  select count(*) into v_n from app.archive_inbox where batch = p_batch;
  if v_n <> (select coalesce(sum((v ->> 0)::bigint), 0) from jsonb_each(p_manifest) e(k, v)) then
    raise exception 'the inbox holds % rows, the archive manifest says otherwise', v_n;
  end if;
  perform set_config('session_replication_role', 'replica', true);
  perform set_config('core.closure_bypass', 'on', true);
  for t in select i.tbl, min(i.ord) as o, (array_agg(i.data))[1] as sample from app.archive_inbox i
           where i.batch = p_batch and i.kind = 'row' group by i.tbl order by 2, 1 loop
    select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_cols from pg_attribute a
     where a.attrelid = t.tbl::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' and t.sample ? a.attname;
    execute format('insert into %s (%s) overriding system value select %s from app.archive_inbox i cross join lateral jsonb_populate_record(null::%s, i.data) r where i.batch = $1 and i.tbl = $2 and i.kind = ''row''',
      t.tbl, v_cols, (select string_agg('r.' || x, ', ') from unnest(string_to_array(v_cols, ', ')) x), t.tbl)
      using p_batch, t.tbl;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;
  -- other institutions' pointers back as they were
  for p in select i.tbl, i.data from app.archive_inbox i where i.batch = p_batch and i.kind = 'patch' loop
    select string_agg(format('%I = o.%I', k, k), ', ') into v_set from jsonb_object_keys(p.data -> 'orig') k;
    select string_agg(format('t.%I = r.%I', k, k), ' and ') into v_where from jsonb_object_keys(p.data -> 'pk') k;
    execute format('update %s t set %s from jsonb_populate_record(null::%s, $1) r, jsonb_populate_record(null::%s, $2) o where %s',
      p.tbl, v_set, p.tbl, p.tbl, v_where) using p.data -> 'pk', p.data -> 'orig';
  end loop;
  perform set_config('session_replication_role', 'origin', true);
  -- checked before anything opens: every table's rows and the saved pointers exactly as archived (roots changed status)
  select coalesce(jsonb_object_agg(k, v), '{}') into v_want from jsonb_each(p_manifest) e(k, v) where k not like '%|root';
  select coalesce(jsonb_object_agg(k, v), '{}') into v_live from jsonb_each(core.archive_manifest(p_closure)) e(k, v) where k not like '%|root';
  if v_live is distinct from v_want then
    raise exception 'restored rows do not match the archive: nothing restored';
  end if;
  perform core._closure_put_back(c);
  delete from app.archive_inbox where batch = p_batch;
  update core.closure set status = 'restored_from_archive', restored_at = now(), restored_by_label = p_by, last_error = null, updated_at = now()
   where id = p_closure;
  perform core.closure_log(p_closure, 'restored_from_archive', p_by, jsonb_build_object('batch', p_batch, 'rows', v_total));
  return jsonb_build_object('ok', true, 'rows', v_total);
end $$;

revoke all on function core._arch_sel(regclass, text), core._arch_prepare(bigint), core.archive_rows(bigint, uuid),
  core.archive_manifest(bigint), core.archive_plan(bigint), core.archive_due(), core.archive_begin(bigint, uuid, boolean),
  core.archive_fail(bigint, text), core.archive_copied(bigint, jsonb), core.archive_purge(bigint, uuid, jsonb),
  core.archive_restore(bigint, uuid, jsonb, text) from public, anon, authenticated, service_role;
grant execute on function core._arch_sel(regclass, text), core._arch_prepare(bigint), core.archive_rows(bigint, uuid),
  core.archive_manifest(bigint), core.archive_plan(bigint), core.archive_due(), core.archive_begin(bigint, uuid, boolean),
  core.archive_fail(bigint, text), core.archive_copied(bigint, jsonb), core.archive_purge(bigint, uuid, jsonb),
  core.archive_restore(bigint, uuid, jsonb, text) to postgres;
-- (the console only reads the plan, through the service role)
grant execute on function core.archive_plan(bigint), core._arch_prepare(bigint), core._arch_sel(regclass, text) to service_role;

-- every new table (or a table that gains a tenant key) gets the 0930 guard
create or replace function core._closure_autoattach() returns event_trigger
language plpgsql security definer set search_path = '' as $$
declare o record;
begin
  for o in select * from pg_event_trigger_ddl_commands() where object_type = 'table' and command_tag in ('CREATE TABLE', 'ALTER TABLE') loop
    if o.objid in (select x::oid from core.closure_tables() x)
       and not exists (select 1 from pg_trigger g where g.tgrelid = o.objid and g.tgname = 'aaa_closure_guard' and g.tgparentid = 0
                       and (select count(*) from pg_attribute a where a.attrelid = o.objid and a.attnum > 0 and not a.attisdropped
                              and core.closure_is_key(a.attname, a.atttypid)) + 1 = g.tgnargs) then
      perform core.closure_guard_attach(o.objid::regclass);
    end if;
  end loop;
end $$;
drop event trigger if exists closure_autoattach;
create event trigger closure_autoattach on ddl_command_end when tag in ('CREATE TABLE', 'ALTER TABLE')
  execute function core._closure_autoattach();
