-- 0932: the closure guard (0930) asks "is anything closed at all?" once per transaction instead of once per row: a bulk
-- write of 100,000 rows took 0.84 s more with the guard, now 0.24 s (sandbox). The answer is forgotten whenever
-- core.closure_block changes, so closing or restoring inside a transaction is seen at once.
create or replace function core.closure_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare i int; k text; v_new text; v_old text; v_kind text; v_hit boolean := false; v_memo text := current_setting('core.cb', true);
begin
  -- fast path, once per transaction: is anything closed at all? (core.closure_block's own trigger forgets the answer when it
  -- changes inside the same transaction)
  if v_memo = 'n' or current_setting('core.closure_bypass', true) = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if v_memo is null or v_memo = '' then
    if not exists (select 1 from core.closure_block) then
      perform set_config('core.cb', 'n', true);
      return case when tg_op = 'DELETE' then old else new end;
    end if;
    perform set_config('core.cb', 'y', true);
  end if;
  for i in 1 .. tg_nargs - 1 loop
    k := tg_argv[i]; v_new := null; v_old := null;
    if k = 'school_id' then
      v_kind := 'school';
      if tg_op <> 'DELETE' then v_new := new.school_id::text; end if;
      if tg_op <> 'INSERT' then v_old := old.school_id::text; end if;
    elsif k = 'org_id' then
      v_kind := 'org';
      if tg_op <> 'DELETE' then v_new := new.org_id::text; end if;
      if tg_op <> 'INSERT' then v_old := old.org_id::text; end if;
    elsif k = 'account_id' then
      v_kind := 'account';
      if tg_op <> 'DELETE' then v_new := new.account_id::text; end if;
      if tg_op <> 'INSERT' then v_old := old.account_id::text; end if;
    else
      v_kind := split_part(k, ':', 2);
      if tg_op <> 'DELETE' then v_new := new.id::text; end if;
      if tg_op <> 'INSERT' then v_old := old.id::text; end if;
    end if;
    if exists (select 1 from core.closure_block b where b.kind = v_kind and b.key in (v_new, v_old)) then
      v_hit := true; exit;
    end if;
  end loop;
  if not v_hit then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_argv[0] = 'skip' or pg_trigger_depth() > 1 or current_setting('application_name', true) = 'pg_cron' then
    return null;
  end if;
  raise exception 'This institution''s account is closed, so its data is read-only.' using errcode = 'P0001',
    hint = 'Restore the institution first (console > Closures, or the account''s main admin).';
end $$;

create or replace function core._closure_cb_forget() returns trigger language plpgsql as $$
begin
  perform set_config('core.cb', '', true);
  return null;
end $$;
drop trigger if exists closure_block_forget on core.closure_block;
create trigger closure_block_forget after insert or update or delete on core.closure_block
  for each statement execute function core._closure_cb_forget();
