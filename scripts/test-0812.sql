-- Self-test for 0812 (indexes for foreign keys). Every foreign key in the apps' schemas whose table holds over 2,000 rows has
-- an index starting with its columns, so deleting the row it points at never reads the whole table. Rolled back.
begin;
do $$
declare missing text;
begin
  select string_agg(c.conrelid::regclass || '(' || (select string_agg(attname::text, ',') from pg_attribute where attrelid = c.conrelid and attnum = any(c.conkey)) || ')', ', ')
    into missing
  from pg_constraint c join pg_class cl on cl.oid = c.conrelid
  where c.contype = 'f' and cl.reltuples > 2000
    and c.connamespace::regnamespace::text in ('acad','alum','app','audit','comms','core','desk','exam','fees','fin','hr','ops','plc','public','talk')
    and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indpred is null and i.indisvalid
      and (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] @> c.conkey and (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] <@ c.conkey);
  if missing is not null then raise exception 'FAIL foreign keys without an index: %', missing; end if;
  select string_agg(indexrelid::regclass::text, ', ') into missing from pg_index where not indisvalid or not indisready;
  if missing is not null then raise exception 'FAIL invalid indexes (a concurrent build was interrupted): %', missing; end if;
  raise notice 'test-0812 OK: every foreign key on a table over 2,000 rows has its index, no index is invalid';
end $$;
rollback;
