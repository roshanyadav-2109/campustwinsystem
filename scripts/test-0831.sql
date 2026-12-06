-- Self-test for 0831 (ID card of a student who left). A real card revoked while the student is still here (or suspended):
-- replaced or lost. Revoked as leaving does it (0620: reason "Left the institution", student transferred): the student has left.
-- Rolled back.
begin;
do $$
declare k record; r record;
begin
  select c.id, c.verify_token, c.student_id into k from public.id_card c join public.student s on s.id = c.student_id
   join public.academic_year y on y.id = c.academic_year_id
   where c.status = 'active' and s.status = 'active' and y.is_current and length(c.verify_token) >= 32 limit 1;
  if not found then raise notice 'test-0831 SKIP: no active card'; return; end if;
  update public.student set status = 'suspended' where id = k.student_id;
  update public.id_card set status = 'revoked', revoke_reason = 'Lost' where id = k.id;
  set local role anon;
  select * into r from public.verify_id_card(k.verify_token);
  reset role;
  if r.valid or r.reason not like '%replaced or reported lost%' then raise exception 'FAIL revoked card of a student still here: %', r; end if;
  update public.student set status = 'transferred' where id = k.student_id;
  update public.id_card set revoke_reason = 'Left the institution' where id = k.id;
  set local role anon;
  select * into r from public.verify_id_card(k.verify_token);
  reset role;
  if r.valid or r.reason not like '%has left%' then raise exception 'FAIL card after leaving: %', r; end if;
  raise notice 'test-0831 OK: a lost card and a leaver''s card each give their own reason';
end $$;
rollback;
