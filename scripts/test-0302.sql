-- Self-test for 0302 (bank transfer files). python scripts/dry-run.py supabase/migrations/0302_hr_bank_files.sql scripts/test-0302.sql
-- Sample rows per bank; the layouts are best-effort (unverified), so this checks our own rules: name clean-up, IFSC/account/amount
-- checks, mode by amount (RTGS from 2,00,000; own-bank prefix is an internal transfer), column counts, no formula starts.
begin;
create or replace function pg_temp.eq(p_what text, p_got text, p_want text) returns void language plpgsql as $$
begin if p_got is distinct from p_want then raise exception 'FAIL %: got [%], wanted [%]', p_what, p_got, p_want; end if; end $$;

do $$
declare d date := date '2026-11-30'; f text; l text;
begin
  -- names
  perform pg_temp.eq('name accents/commas', hr._bank_name('Ananya, Sharma ñ Rao'), 'Ananya Sharma Rao');
  perform pg_temp.eq('name leading formula', hr._bank_name('=cmd|x'), 'cmd x');
  perform pg_temp.eq('name leading minus/at', hr._bank_name('-@+ Ravi'), 'Ravi');
  perform pg_temp.eq('name length', length(hr._bank_name(repeat('A', 80)))::text, '35');
  perform pg_temp.eq('name empty', hr._bank_name('नमस्ते'), '');
  perform pg_temp.eq('name keeps dots and ampersand', hr._bank_name('A. K. & Sons (HUF)'), 'A. K. & Sons (HUF)');
  -- checks
  perform pg_temp.eq('ok', coalesce(hr._bank_issue('Ravi', '123456789012', 'HDFC0001234', 100), 'none'), 'none');
  perform pg_temp.eq('ifsc short', (hr._bank_issue('Ravi', '123456789012', 'HDFC001234', 100) is not null)::text, 'true');
  perform pg_temp.eq('ifsc zero rule', (hr._bank_issue('Ravi', '123456789012', 'HDFC1001234', 100) is not null)::text, 'true');
  perform pg_temp.eq('ifsc lower', (hr._bank_issue('Ravi', '123456789012', 'hdfc0001234', 100) is not null)::text, 'true');
  perform pg_temp.eq('acct short', (hr._bank_issue('Ravi', '12345678', 'HDFC0001234', 100) is not null)::text, 'true');
  perform pg_temp.eq('acct long', (hr._bank_issue('Ravi', '1234567890123456789', 'HDFC0001234', 100) is not null)::text, 'true');
  perform pg_temp.eq('acct 18 ok', coalesce(hr._bank_issue('Ravi', '123456789012345678', 'HDFC0001234', 100), 'none'), 'none');
  perform pg_temp.eq('acct junk', (hr._bank_issue('Ravi', '1234-5678 9012', 'HDFC0001234', 100) is not null)::text, 'true');
  perform pg_temp.eq('amount zero', (hr._bank_issue('Ravi', '123456789012', 'HDFC0001234', 0) is not null)::text, 'true');
  perform pg_temp.eq('amount huge', (hr._bank_issue('Ravi', '123456789012', 'HDFC0001234', 1000000000) is not null)::text, 'true');
  perform pg_temp.eq('name empty check', (hr._bank_issue('', '123456789012', 'HDFC0001234', 5) is not null)::text, 'true');
  -- modes
  perform pg_temp.eq('neft', hr._bank_mode(199999.99, 'SBIN0001234', null), 'NEFT');
  perform pg_temp.eq('rtgs edge', hr._bank_mode(200000, 'SBIN0001234', null), 'RTGS');
  perform pg_temp.eq('internal', hr._bank_mode(500000, 'HDFC0001234', 'HDFC'), 'IFT');
  perform pg_temp.eq('other bank', hr._bank_mode(500000, 'SBIN0001234', 'HDFC'), 'RTGS');
  -- layouts: sample row per bank
  foreach f in array array['generic', 'icici', 'sbi', 'axis', 'kotak'] loop
    l := hr._bank_line(f, 'E01', 'Asha One', '111122223333', 'SBIN0001234', 'State Bank', 45000.5, 'NEFT', 'Salary Nov 2026', d);
    raise notice '% -> %', f, l;
    if l like '%"%' then raise exception 'FAIL % unexpected quoting %', f, l; end if;
    perform pg_temp.eq(f || ' amount', (regexp_match(l, '45000\.50'))[1], '45000.50');
  end loop;
  perform pg_temp.eq('generic bank comma stripped', hr._bank_line('generic', 'E01', 'Asha', '111122223333', 'SBIN0001234', 'A, B Bank', 1, 'NEFT', 'x', d), 'E01,Asha,111122223333,SBIN0001234,A  B Bank,1.00,x,NEFT');
  l := hr._bank_line('hdfc', 'E-01', 'Asha One', '111122223333', 'SBIN0001234', 'State Bank', 250000, 'RTGS', 'Salary Nov 2026', d);
  perform pg_temp.eq('hdfc 28 columns', (length(l) - length(replace(l, ',', '')) + 1)::text, '28');
  perform pg_temp.eq('hdfc type R', split_part(l, ',', 1), 'R');
  perform pg_temp.eq('hdfc code', split_part(l, ',', 2), 'E01');
  perform pg_temp.eq('hdfc date', split_part(l, ',', 23), '30/11/2026');
  perform pg_temp.eq('hdfc ifsc', split_part(l, ',', 25), 'SBIN0001234');
  perform pg_temp.eq('hdfc internal', split_part(hr._bank_line('hdfc', 'E1', 'A', '111122223333', 'HDFC0001234', null, 1, 'IFT', 'x', d), ',', 1), 'I');
  perform pg_temp.eq('hdfc no header', coalesce(hr._bank_head('hdfc'), 'none'), 'none');
  perform pg_temp.eq('icici header cols', (length(hr._bank_head('icici')) - length(replace(hr._bank_head('icici'), ',', '')) + 1)::text, '6');
  perform pg_temp.eq('sbi header cols', (length(hr._bank_head('sbi')) - length(replace(hr._bank_head('sbi'), ',', '')) + 1)::text, '6');
  perform pg_temp.eq('kotak own', hr._bank_own('kotak'), 'KKBK');
  -- formula safety in the code column
  perform pg_temp.eq('code formula quoted', hr._bank_line('axis', '=1+1', 'A', '111122223333', 'UTIB0001234', null, 1, 'IFT', 'x', d), 'IFT,A,111122223333,UTIB0001234,1.00,x,"''=1+1"');
end $$;

-- the builder runs on an empty organisation (no payslips): no rows, no failure, nothing recorded
do $$
declare o uuid; j jsonb;
begin
  insert into core.organisation (name, kind) values ('Sample — HR bank files', 'business') returning id into o;
  j := hr._bank_core('held', null, o, 'axis', false, true, true);
  if (j ->> 'rows')::int <> 0 or (j ->> 'content') <> hr._bank_head('axis') || E'\r\n' then raise exception 'FAIL empty held %', j; end if;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'hr' and p.proname = 'held_payout_file') <> 1 then
    raise exception 'FAIL held_payout_file has more than one version';
  end if;
end $$;
rollback;
