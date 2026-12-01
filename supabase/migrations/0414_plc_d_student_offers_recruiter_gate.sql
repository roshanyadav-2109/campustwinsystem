-- Eternity Placement, package D follow-up (0414): the student's own offer list with company names, and the institution's
-- "companies may record offers" switch (package E's plc.recruiter_setting.allow_offers) enforced on every offer a recruiter writes.
--   plc.my_offers(org)   the signed-in student's offers (company row security is office-only, so the name comes from here).
--   trigger plc._d_offer_recruiter_gate on plc.offer: a recruiter (not office) inserting or changing an offer needs allow_offers = true,
--   and a new offer must be for an applicant whose profile the company may see (package E's plc._rec_can_see: drive opened to the
--   company and the student's consent) or a PPO for the company's own intern.
-- Idempotent. Needs 0408 and 0410.
begin;

create or replace function plc.my_offers(p_org uuid)
returns table (id bigint, kind text, title text, company text, ctc_total numeric, ctc_breakup jsonb, location text, joining_date date, offered_on date,
  accept_by date, status text, status_reason text, has_letter boolean, letter_name text, decided_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select o.id, o.kind, o.title, c.name, o.ctc_total, o.ctc_breakup, o.location, o.joining_date, o.offered_on, o.accept_by, o.status, o.status_reason,
         o.letter_key is not null, o.letter_name, o.decided_at
    from plc.offer o join plc.company c on c.id = o.company_id
   where o.org_id = p_org and o.student_id = plc.my_student(p_org)
   order by o.offered_on desc, o.id desc limit 100
$$;
revoke all on function plc.my_offers(uuid) from public, anon;
grant execute on function plc.my_offers(uuid) to authenticated;

create or replace function plc._d_offer_recruiter_gate() returns trigger
language plpgsql security definer set search_path = '' as $$
declare ok boolean;
begin
  if auth.uid() is null or plc._d_offer_office(new.org_id, new.student_id) or plc.my_student(new.org_id) = new.student_id
     or not plc._d_is_recruiter(new.org_id, new.company_id) then
    return new;
  end if;
  ok := false;
  if to_regclass('plc.recruiter_setting') is not null then
    execute 'select coalesce((select s.allow_offers from plc.recruiter_setting s where s.org_id = $1), false)' into ok using new.org_id;
  end if;
  if not coalesce(ok, false) then
    raise exception 'The institution records offers itself; send the offer to the placement office' using errcode = '42501';
  end if;
  -- a new offer from a recruiter: only for an applicant the company may see (drive opened to it, student consented), or a PPO
  -- from the company's own intern
  if tg_op = 'INSERT' then
    if new.application_id is not null then
      if to_regprocedure('plc._rec_can_see(uuid,bigint,text)') is null then raise exception 'Not allowed' using errcode = '42501'; end if;
      execute 'select plc._rec_can_see($1, $2, ''profile_share'')' into ok using new.org_id, new.application_id;
      if not coalesce(ok, false) then raise exception 'This applicant has not shared their profile with your company' using errcode = '42501'; end if;
    elsif new.internship_id is null or not exists (select 1 from plc.internship i where i.id = new.internship_id and i.company_id = new.company_id) then
      raise exception 'Not allowed' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
revoke all on function plc._d_offer_recruiter_gate() from public, anon, authenticated;
drop trigger if exists d_offer_recruiter_gate on plc.offer;
create trigger d_offer_recruiter_gate before insert or update on plc.offer for each row execute function plc._d_offer_recruiter_gate();

notify pgrst, 'reload schema';
commit;
