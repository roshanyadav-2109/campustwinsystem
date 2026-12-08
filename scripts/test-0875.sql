-- Self-test for 0875 (account rename, mark as test data). Rolled-back dry run; raises on failure.
do $$
declare s bigint; o uuid; a uuid; ok boolean;
begin
  insert into public.school (name, slug, is_sample) values ('QA Console School', 'qa-console-' || substr(md5(random()::text), 1, 8), false) returning id, org_id into s, o;
  a := core.account_of_org(o);
  perform core.account_rename(a, '  QA Renamed Account  ', 'qa@example.com');
  if (select name from core.institution_account where id = a) <> 'QA Renamed Account' then raise exception 'FAIL rename'; end if;
  if not exists (select 1 from core.audit_event where action = 'account.renamed' and entity_id = a::text) then raise exception 'FAIL rename not audited'; end if;
  ok := false; begin perform core.account_rename(a, '   ', 'qa@example.com'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL empty name accepted'; end if;
  ok := false; begin perform core.account_rename(gen_random_uuid(), 'x', 'qa@example.com'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL unknown account accepted'; end if;
  perform core.school_mark_test(s, true, 'qa@example.com');
  if not (select is_sample from public.school where id = s) then raise exception 'FAIL mark test'; end if;
  perform core.school_mark_test(s, false, 'qa@example.com');
  if (select is_sample from public.school where id = s) then raise exception 'FAIL unmark test'; end if;
  if (select count(*) from core.audit_event where action = 'school.test_data_set' and entity_id = s::text) <> 2 then raise exception 'FAIL test flag not audited'; end if;
  ok := false; begin perform core.school_mark_test(-1, true, 'qa@example.com'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL unknown school accepted'; end if;
end $$;
