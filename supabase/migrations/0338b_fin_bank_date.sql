-- 0338b: package F's 0336 replaced fin._safe_date(text) with a YYYYMMDD reader, so every bank statement date (YYYY-MM-DD) became invalid.
-- Bank import gets its own date helper (fin._bank_date) and bank_import_rows is repointed (live definition taken first).
begin;
create or replace function fin._bank_date(p text) returns date
language plpgsql immutable set search_path = '' as $$
begin
  if p is null or p !~ '^\d{4}-\d{2}-\d{2}$' then return null; end if;
  return p::date;
exception when others then return null;
end $$;
revoke execute on function fin._bank_date(text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION fin.bank_import_rows(p_bank bigint, p_import bigint, p_file text, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare b fin.bank_account; im fin.bank_import; v_n integer; v_added integer; v_inv integer; v_dup integer; v_min date; v_max date;
begin
  select * into b from fin.bank_account where id = p_bank;
  if not found or auth.uid() is null or not fin._bank_manage(b.org_id) then raise exception 'You cannot import statements here'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'No rows'; end if;
  v_n := jsonb_array_length(p_rows);
  if v_n > 1000 then raise exception 'Send at most 1000 rows at a time'; end if;
  if p_import is null then
    insert into fin.bank_import (org_id, bank_account_id, file_name) values (b.org_id, b.id, left(p_file, 200)) returning * into im;
  else
    select * into im from fin.bank_import where id = p_import and bank_account_id = b.id and imported_by is not distinct from auth.uid();
    if not found then raise exception 'That import is not yours or is closed'; end if;
  end if;
  perform set_config('fin.quiet', 'on', true);
  create temp table if not exists _bsl_in (ord int, d date, vd date, t text, r text, dr numeric, cr numeric, bal numeric, ok boolean, h text, n int) on commit drop;
  delete from pg_temp._bsl_in where true;
  insert into pg_temp._bsl_in (ord, d, vd, t, r, dr, cr, bal, ok)
  select x.ord::int,
         fin._bank_date(x.j ->> 'd'), fin._bank_date(x.j ->> 'v'),
         left(btrim(coalesce(x.j ->> 't', '')), 400), nullif(left(btrim(coalesce(x.j ->> 'r', '')), 80), ''),
         case when coalesce(x.j ->> 'dr', '0') ~ '^\d{1,13}(\.\d{1,2})?$' then coalesce(x.j ->> 'dr', '0')::numeric end,
         case when coalesce(x.j ->> 'cr', '0') ~ '^\d{1,13}(\.\d{1,2})?$' then coalesce(x.j ->> 'cr', '0')::numeric end,
         case when x.j ->> 'b' ~ '^-?\d{1,13}(\.\d{1,2})?$' then (x.j ->> 'b')::numeric end,
         true
    from jsonb_array_elements(p_rows) with ordinality as x(j, ord);
  update pg_temp._bsl_in set ok = (d is not null and d between date '2000-01-01' and date '2100-01-01' and dr is not null and cr is not null
                                   and ((dr > 0) <> (cr > 0))) where true;
  select count(*) filter (where not ok) into v_inv from pg_temp._bsl_in;
  update pg_temp._bsl_in set h = md5(concat_ws('|', d, lower(t), coalesce(r, ''), dr, cr, coalesce(bal::text, ''))) where ok;
  -- occurrence number: nth identical line of this file (counting chunks already stored for this import)
  update pg_temp._bsl_in i set n = x.rn + (select count(*) from fin.bank_statement_line s where s.import_id = im.id and s.hash = i.h)
    from (select ord, row_number() over (partition by h order by ord) rn from pg_temp._bsl_in where ok) x
   where i.ord = x.ord and i.ok;
  with ins as (
    insert into fin.bank_statement_line (org_id, bank_account_id, import_id, seq, txn_date, value_date, description, reference, debit, credit, balance, hash, dup)
    select b.org_id, b.id, im.id, im.received + i.ord, i.d, i.vd, i.t, i.r, i.dr, i.cr, i.bal, i.h, i.n
      from pg_temp._bsl_in i where i.ok
    on conflict (bank_account_id, hash, dup) do nothing
    returning txn_date)
  select count(*), min(txn_date), max(txn_date) into v_added, v_min, v_max from ins;
  v_dup := (v_n - v_inv) - v_added;
  update fin.bank_import set received = received + v_n, added = added + v_added, duplicates = duplicates + v_dup, invalid = invalid + v_inv,
         first_date = least(first_date, v_min), last_date = greatest(last_date, v_max)
   where id = im.id;
  perform set_config('fin.quiet', '', true);
  if v_added > 0 then
    perform fin._log(b.org_id, 'batch', 'imported', 'bank_statement_line', im.id::text, coalesce(p_file, 'statement'), null, null, null,
                     jsonb_build_object('rows', v_added, 'duplicates', v_dup, 'invalid', v_inv, 'bank_account', b.id));
  end if;
  return jsonb_build_object('import_id', im.id, 'received', v_n, 'added', v_added, 'duplicates', v_dup, 'invalid', v_inv);
end $function$;
revoke execute on function fin.bank_import_rows(bigint, bigint, text, jsonb) from public, anon;
grant execute on function fin.bank_import_rows(bigint, bigint, text, jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
