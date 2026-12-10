-- 0946 Certificates: students and parents ask in CampusTwin, the office prepares and issues in Eternity Desk, the issued
-- certificate shows in CampusTwin (owner, 10 Dec 2026: students and parents use only CampusTwin; each office works in its
-- own product).
--   CampusTwin (students; parents of school students):
--     public.cert_home()                      what they may ask for, their requests, their certificates
--     public.cert_request_new(...)            a request: it lands in the campus's Eternity Desk (CONFIRMED campus link,
--                                             core.campus_link product 'desk'), as a Desk request of the type
--                                             "Certificate request" (made once per help desk) plus a row in desk.cert_request
--     public.cert_request_withdraw(id)        while nobody has started on it
--     public.my_certificate_file(id)          the stored file of one of their own issued certificates (the app opens it)
--     the public QR check (public.verify_certificate) is unchanged.
--   Eternity Desk (agents of that help desk, campus-limited roles respected):
--     desk.cert_queue / cert_start / cert_fee (a fee as a bill on the student: public.ct_raise_bill, so it lands in
--     CampusTwin fees or Eternity Finance, wherever the campus keeps fees) / cert_issue / cert_reject,
--     and the register: desk.cert_register / cert_record (an old or outside certificate) / cert_import (the old register)
--     / cert_cancel / cert_file / cert_campuses.
--     Issuing writes the certificate into the SAME register CampusTwin always used (public.certificate: numbering, frozen
--     content, the QR token), closes the Desk request with a reply, and tells the student (and, in schools, the parents).
--   The register table stays where it is (least risk: QR links already printed keep working, no rows move; live had none);
--   CampusTwin's own screens and write rights on it are removed: the register is now kept from Desk only (security-definer
--   functions; CampusTwin staff keep reading it).
--   Files: Desk's own private store (the same one its request attachments use), keys desk/<org>/certificates/...;
--   public.certificate.file_store says which store holds a file (older uploads stay in CampusTwin's private store).
--   Kinds: transfer, bonafide, character, conduct, fee for every edition; migration, provisional degree and medium of
--   instruction for colleges and universities.
-- Self-test: scripts/test-0946.sql. Idempotent.
begin;

-- ------------------------------------------------------------ 1. the register (public.certificate)
alter table public.certificate drop constraint if exists certificate_kind_check;
alter table public.certificate add constraint certificate_kind_check
  check (kind in ('transfer', 'bonafide', 'character', 'migration', 'provisional_degree', 'conduct', 'medium_of_instruction', 'fee'));
alter table public.certificate add column if not exists file_store text not null default 'campustwin';
alter table public.certificate add column if not exists issued_in text not null default 'campustwin';
alter table public.certificate add column if not exists issued_by_user uuid;
alter table public.certificate add column if not exists issued_by_name text;
alter table public.certificate add column if not exists desk_org uuid;
alter table public.certificate add column if not exists request_id bigint;
do $c$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.certificate'::regclass and conname = 'certificate_desk_ck') then
    alter table public.certificate add constraint certificate_desk_ck check (
      file_store in ('campustwin', 'desk') and issued_in in ('campustwin', 'desk')
      and (issued_by_name is null or char_length(issued_by_name) <= 150));
  end if;
end $c$;
create index if not exists idx_certificate_request on public.certificate (request_id) where request_id is not null;

create or replace function public.certificate_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_prefix text; v_last int;
begin
  if tg_op = 'INSERT' then
    new.status := 'issued'; new.copies := 0; new.cancelled_at := null; new.cancel_reason := null; new.issued_at := now();
    if new.source = 'issued' then
      v_prefix := case new.kind when 'transfer' then 'TC' when 'bonafide' then 'BC' when 'migration' then 'MC' when 'provisional_degree' then 'PDC'
                                when 'conduct' then 'CON' when 'medium_of_instruction' then 'MOI' when 'fee' then 'FC' else 'CC' end
                  || '/' || to_char(now() at time zone 'Asia/Kolkata', 'YYYY') || '/';
      perform pg_advisory_xact_lock(hashtextextended('certificate:' || new.school_id || ':' || v_prefix, 0));
      select coalesce(max(substr(c.number, length(v_prefix) + 1)::int), 0) into v_last
        from public.certificate c
       where c.school_id = new.school_id and c.number like v_prefix || '%'
         and substr(c.number, length(v_prefix) + 1) ~ '^[0-9]{1,9}$';
      new.number := v_prefix || lpad((v_last + 1)::text, 4, '0');
      new.issued_on := (now() at time zone 'Asia/Kolkata')::date;
    else
      if new.issued_on is null then raise exception 'Enter the date of issue'; end if;
      new.number := nullif(btrim(coalesce(new.number, '')), '');
    end if;
    return new;
  end if;
  if new.content is distinct from old.content or new.number is distinct from old.number or new.kind is distinct from old.kind
     or new.student_id is distinct from old.student_id or new.verify_token is distinct from old.verify_token or new.school_id is distinct from old.school_id
     or new.source is distinct from old.source or new.issued_on is distinct from old.issued_on
     or new.issued_in is distinct from old.issued_in or new.request_id is distinct from old.request_id or new.desk_org is distinct from old.desk_org then
    raise exception 'An issued certificate cannot be changed';
  end if;
  if new.file_key is distinct from old.file_key and old.file_key is not null then raise exception 'This certificate already has a file'; end if;
  if new.file_store is distinct from old.file_store and old.file_key is not null then raise exception 'This certificate already has a file'; end if;
  if old.status = 'cancelled' and new.status = 'issued' then raise exception 'A cancelled certificate cannot be brought back'; end if;
  if new.status = 'cancelled' and old.status = 'issued' then new.cancelled_at := now(); end if;
  if new.copies < old.copies then raise exception 'Copies only go up'; end if;
  return new;
end $$;

-- CampusTwin no longer writes the register: Desk does, through its functions
drop policy if exists certificate_office on public.certificate;
drop policy if exists certificate_office_update on public.certificate;
revoke insert, update, delete on public.certificate from authenticated;

-- a certificate fee as a CampusTwin charge kind (Finance books get a "Certificate fee" head)
create or replace function fin._fee_ct_head_name(p_key text) returns text
language sql immutable set search_path = '' as $$
  select case p_key
    when 'exam' then 'Examination fee'
    when 'supplementary' then 'Supplementary and improvement exam fee'
    when 'revaluation' then 'Revaluation fee'
    when 'retotalling' then 'Retotalling fee'
    when 'photocopy' then 'Answer script photocopy fee'
    when 'transcript' then 'Transcript fee'
    when 'course' then 'Course registration fee'
    when 're_registration' then 'Course re-registration fee'
    when 'semester_late' then 'Late semester registration fee'
    when 'condonation' then 'Attendance condonation fee'
    when 'transfer' then 'Campus transfer fee'
    when 'mess' then 'Mess charges'
    when 'opening' then 'Opening dues'
    when 'other' then 'Other fees from CampusTwin'
    when 'certificate' then 'Certificate fee'
  end
$$;

-- ------------------------------------------------------------ 2. requests (Desk)
alter table desk.ticket_type add column if not exists system_key text;
create unique index if not exists ticket_type_system_key on desk.ticket_type (org_id, system_key) where system_key is not null;

create table if not exists desk.cert_request (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  school_id      bigint not null references public.school(id) on delete cascade,
  student_id     bigint not null references public.student(id) on delete cascade,
  filed_by       text not null check (filed_by in ('student', 'parent')),
  guardian_id    bigint references public.guardian(id) on delete set null,
  kind           text not null check (kind in ('transfer', 'bonafide', 'character', 'migration', 'provisional_degree', 'conduct', 'medium_of_instruction', 'fee')),
  copies         smallint not null default 1 check (copies between 1 and 5),
  purpose        text check (purpose is null or char_length(purpose) <= 300),
  status         text not null default 'requested' check (status in ('requested', 'in_progress', 'issued', 'rejected', 'withdrawn')),
  fee            numeric(12,2) check (fee is null or fee >= 0),
  bill_id        bigint,
  ticket_id      bigint,
  certificate_id bigint references public.certificate(id) on delete set null,
  reply          text check (reply is null or char_length(reply) <= 300),
  idem           text not null check (char_length(idem) between 8 and 100),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  decided_by     uuid,
  decided_at     timestamptz,
  unique (org_id, idem)
);
create unique index if not exists cert_request_one_open on desk.cert_request (student_id, kind) where status in ('requested', 'in_progress');
create index if not exists cert_request_queue on desk.cert_request (org_id, status, created_at desc);
create index if not exists cert_request_school on desk.cert_request (school_id);
create index if not exists cert_request_student on desk.cert_request (student_id);
create index if not exists cert_request_guardian on desk.cert_request (guardian_id) where guardian_id is not null;
create index if not exists cert_request_cert on desk.cert_request (certificate_id) where certificate_id is not null;
create index if not exists cert_request_ticket on desk.cert_request (ticket_id) where ticket_id is not null;

alter table desk.cert_request enable row level security;
drop policy if exists cert_request_org on desk.cert_request;
create policy cert_request_org on desk.cert_request as restrictive for all to authenticated using (desk.role(org_id) is not null);
drop policy if exists cert_request_read on desk.cert_request;
create policy cert_request_read on desk.cert_request for select to authenticated
  using (desk.has_role(org_id, 'viewer') and (desk.campus_limit(org_id) is null or school_id = any (desk.campus_limit(org_id))));
revoke all on desk.cert_request from public, anon, authenticated;
grant select on desk.cert_request to authenticated;
grant all on desk.cert_request to service_role;

-- ------------------------------------------------------------ 3. helpers
create or replace function desk._cert_label(p_kind text) returns text
language sql immutable set search_path = '' as $$
  select case p_kind when 'transfer' then 'Transfer certificate (TC)' when 'bonafide' then 'Bonafide certificate'
    when 'character' then 'Character certificate' when 'conduct' then 'Conduct certificate' when 'fee' then 'Fee certificate'
    when 'migration' then 'Migration certificate' when 'provisional_degree' then 'Provisional degree certificate'
    when 'medium_of_instruction' then 'Medium of instruction certificate' else p_kind end
$$;

-- what an edition may ask for
create or replace function desk._cert_kinds(p_edition text) returns text[]
language sql immutable set search_path = '' as $$
  select case when p_edition in ('college', 'university')
    then array['bonafide', 'character', 'conduct', 'transfer', 'migration', 'provisional_degree', 'medium_of_instruction', 'fee']
    else array['bonafide', 'character', 'conduct', 'transfer', 'fee'] end
$$;

-- the campuses this help desk keeps certificates for: confirmed links only, within the caller's campus limit
create or replace function desk._cert_campuses(p_org uuid) returns bigint[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct l.school_id order by l.school_id), '{}') from core.campus_link l
   where l.target_org = p_org and l.product = 'desk' and l.confirmed
     and (desk.campus_limit(p_org) is null or l.school_id = any (desk.campus_limit(p_org)))
$$;

-- the "Certificate request" type of a help desk, made once (not on the general request form: it is asked for from CampusTwin)
create or replace function desk._cert_type(p_org uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint; v_team bigint; v_name text := 'Certificate request';
begin
  select ty.id into v from desk.ticket_type ty where ty.org_id = p_org and ty.system_key = 'certificate';
  if v is not null then return v; end if;
  insert into desk.settings (org_id, display_name) select o.id, left(o.name, 200) from core.organisation o where o.id = p_org on conflict (org_id) do nothing;
  -- the team that already takes certificate requests in the ready-made set, if there is one
  select ty.default_team_id into v_team from desk.ticket_type ty
   where ty.org_id = p_org and ty.name = 'Certificate or letter request' and ty.default_team_id is not null order by ty.id limit 1;
  if exists (select 1 from desk.ticket_type ty where ty.org_id = p_org and ty.name = v_name) then v_name := 'Certificate request (CampusTwin)'; end if;
  insert into desk.ticket_type (org_id, name, kind, description, audience, public, default_team_id, sort, system_key)
  values (p_org, v_name, 'request', 'Asked for by a student or parent in CampusTwin. Issue it from Certificates.', 'anyone', false, v_team, 900, 'certificate')
  returning id into v;
  return v;
end $$;

-- a public reply on the request and close it
create or replace function desk._cert_close(p_ticket bigint, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_ticket is null then return; end if;
  insert into desk.message (org_id, ticket_id, author_kind, author_user_id, author_name, body, internal, via)
  select t.org_id, t.id, 'agent', auth.uid(), 'Certificates', left(p_body, 2000), false, 'system' from desk.ticket t where t.id = p_ticket;
  update desk.ticket set status = 'closed', resolved_at = coalesce(resolved_at, now()), closed_at = now()
   where id = p_ticket and status <> 'closed';
end $$;

create or replace function desk._cert_who() returns text
language sql stable security definer set search_path = '' as $$
  select left(coalesce(nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''), nullif(btrim(u.raw_user_meta_data ->> 'name'), ''), u.email, 'Office'), 150)
    from auth.users u where u.id = auth.uid()
$$;

-- one request this agent may work on
create or replace function desk._cert_req(p_org uuid, p_id bigint, p_write boolean) returns desk.cert_request
language plpgsql stable security definer set search_path = '' as $$
declare r desk.cert_request;
begin
  if not desk.has_role(p_org, case when p_write then 'agent' else 'viewer' end) then raise exception 'Not allowed'; end if;
  if p_write and not desk.writable(p_org) then raise exception 'This help desk is read-only now'; end if;
  select * into r from desk.cert_request x where x.id = p_id and x.org_id = p_org and x.school_id = any (desk._cert_campuses(p_org));
  if r.id is null then raise exception 'Request not found'; end if;
  return r;
end $$;

-- ------------------------------------------------------------ 4. CampusTwin: the signed-in student or parent
-- the students the person may ask for: themselves, or (parents of school students) their children here
create or replace function desk._cert_mine() returns table (kind text, student_id bigint, guardian_id bigint, school_id bigint, edition text, org_id uuid, name text, email text, person_ref text)
language plpgsql stable security definer set search_path = '' as $$
declare c record;
begin
  select * into c from desk._grv_me();
  if c.me_kind is null then return; end if;
  if c.me_kind = 'parent' and c.me_edition <> 'school' then return; end if;
  return query
  select c.me_kind, st.id, c.me_guardian, c.me_school, c.me_edition, c.me_org, c.me_name, c.me_email, c.me_ref
    from public.student st
   where st.school_id = c.me_school and (
         (c.me_kind = 'student' and st.id = c.me_student)
      or (c.me_kind = 'parent' and st.id in (select gs.student_id from public.guardian_student gs where gs.guardian_id = c.me_guardian)));
end $$;

create or replace function public.cert_home() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c record; v_ids bigint[]; v_kind text; v_ed text; v_org uuid;
begin
  select array_agg(m.student_id), min(m.kind), min(m.edition), (array_agg(m.org_id))[1] into v_ids, v_kind, v_ed, v_org from desk._cert_mine() m;
  if v_ids is null then
    select * into c from desk._grv_me();
    return jsonb_build_object('can', false, 'reason', case when c.me_kind = 'parent' then 'parents' end);
  end if;
  return jsonb_build_object('can', true, 'on', v_org is not null, 'kind', v_kind, 'edition', v_ed,
    'writable', v_org is not null and desk.writable(v_org),
    'kinds', (select jsonb_agg(jsonb_build_object('key', k, 'label', desk._cert_label(k)) order by o) from unnest(desk._cert_kinds(v_ed)) with ordinality x(k, o)),
    'students', (select jsonb_agg(jsonb_build_object('id', st.id, 'name', st.full_name) order by st.full_name) from public.student st where st.id = any (v_ids)),
    'requests', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'student', st.full_name, 'kind', r.kind, 'label', desk._cert_label(r.kind), 'copies', r.copies, 'purpose', r.purpose,
        'status', r.status, 'fee', r.fee, 'fee_paid', case when r.bill_id is not null then (select b.status = 'paid' from fees.bill b where b.id = r.bill_id) end,
        'reply', r.reply, 'created_at', r.created_at, 'decided_at', r.decided_at,
        'ref', (select t.ref from desk.ticket t where t.id = r.ticket_id)) order by r.created_at desc)
      from (select * from desk.cert_request x where x.student_id = any (v_ids) order by x.created_at desc limit 50) r
      join public.student st on st.id = r.student_id), '[]'::jsonb),
    'certificates', coalesce((select jsonb_agg(jsonb_build_object(
        'id', ce.id, 'student', st.full_name, 'kind', ce.kind, 'label', desk._cert_label(ce.kind), 'number', ce.number, 'issued_on', ce.issued_on,
        'has_file', ce.file_key is not null, 'token', ce.verify_token) order by ce.issued_on desc, ce.id desc)
      from public.certificate ce join public.student st on st.id = ce.student_id
     where ce.student_id = any (v_ids) and ce.status = 'issued'), '[]'::jsonb));
end $$;

-- p_purpose: why it is needed (optional); p_idem: one-time key from the form (a double submit makes one request)
create or replace function public.cert_request_new(p_student bigint, p_kind text, p_copies int, p_purpose text, p_idem text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m record; v_type bigint; r jsonb; v_tid bigint; v_id bigint; v_purpose text := left(nullif(btrim(coalesce(p_purpose, '')), ''), 300);
  v_no text; v_class text; tk desk.ticket; u uuid; v_dup desk.cert_request;
begin
  select * into m from desk._cert_mine() x where x.student_id = p_student;
  if m.student_id is null then raise exception 'Choose whose certificate this is'; end if;
  if m.org_id is null then raise exception 'Your institution has not set up certificate requests yet'; end if;
  if not desk.writable(m.org_id) then raise exception 'Requests are closed for now. Please try again later.'; end if;
  if p_kind is null or not (p_kind = any (desk._cert_kinds(m.edition))) then raise exception 'Choose the certificate'; end if;
  if p_copies is null or p_copies not between 1 and 5 then raise exception 'Copies: 1 to 5'; end if;
  if p_idem is null or char_length(p_idem) not between 8 and 100 then raise exception 'Please reload the page and try again'; end if;
  select * into v_dup from desk.cert_request x where x.org_id = m.org_id and x.idem = p_idem;
  if v_dup.id is not null then return jsonb_build_object('id', v_dup.id, 'ref', (select t.ref from desk.ticket t where t.id = v_dup.ticket_id)); end if;
  if exists (select 1 from desk.cert_request x where x.student_id = p_student and x.kind = p_kind and x.status in ('requested', 'in_progress')) then
    raise exception 'This certificate is already asked for and not ready yet';
  end if;
  if not desk.rate_hit('cert:' || m.person_ref, 10, 3600) then raise exception 'You have asked for several certificates in the last hour. Please wait a little.'; end if;
  v_type := desk._cert_type(m.org_id);
  select coalesce(st.university_reg_no, st.admission_no) into v_no from public.student st where st.id = p_student;
  select btrim(coalesce(cl.name, '') || ' ' || coalesce(sc.name, '')) into v_class
    from public.student_enrollment e join public.section sc on sc.id = e.section_id left join public.class cl on cl.id = sc.class_id
   where e.student_id = p_student and e.status = 'active' order by e.academic_year_id desc, e.id desc limit 1;
  r := desk._create_ticket(m.org_id, jsonb_build_object(
         'source', 'api', 'source_product', 'campustwin', 'source_ref', 'cert:' || p_idem, 'type_id', v_type, 'kind', 'request',
         'subject', left(desk._cert_label(p_kind) || ' for ' || (select st.full_name from public.student st where st.id = p_student), 200),
         'description', left(concat_ws(E'\n', desk._cert_label(p_kind) || ', ' || p_copies || ' cop' || case when p_copies = 1 then 'y' else 'ies' end,
                                      case when v_purpose is not null then 'Needed for: ' || v_purpose end,
                                      'Issue it from Certificates in Eternity Desk; the student gets it in CampusTwin.'), 8000),
         'answers', jsonb_strip_nulls(jsonb_build_object('student_ref', left(v_no, 40), 'class_section', nullif(v_class, ''))),
         'campus_ref', left((select s.name from public.school s where s.id = m.school_id), 100),
         'requester', jsonb_build_object('name', coalesce(m.name, 'Requester'), 'email', m.email, 'person_ref', m.person_ref, 'kind', m.kind, 'verified', true)), null);
  v_tid := (r ->> 'id')::bigint;
  update desk.ticket set campus_id = m.school_id where id = v_tid and campus_id is distinct from m.school_id;
  insert into desk.cert_request (org_id, school_id, student_id, filed_by, guardian_id, kind, copies, purpose, ticket_id, idem)
  values (m.org_id, m.school_id, p_student, m.kind, case when m.kind = 'parent' then m.guardian_id end, p_kind, p_copies, v_purpose, v_tid, p_idem)
  returning id into v_id;
  select * into tk from desk.ticket where id = v_tid;
  for u in (select tm.user_id from desk.team_member tm where tm.team_id = tk.team_id limit 30) loop
    if u is distinct from tk.assignee_id then perform desk.notify(tk.org_id, u, tk.id, 'new_in_queue'); end if;
  end loop;
  return jsonb_build_object('id', v_id, 'ref', tk.ref);
end $$;

create or replace function public.cert_request_withdraw(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare r desk.cert_request;
begin
  select x.* into r from desk.cert_request x where x.id = p_id and x.student_id in (select m.student_id from desk._cert_mine() m);
  if r.id is null then raise exception 'Request not found'; end if;
  if r.status <> 'requested' then raise exception 'The office has started on it. Write to them from My requests instead.'; end if;
  update desk.cert_request set status = 'withdrawn', updated_at = now(), decided_at = now() where id = r.id;
  perform desk._cert_close(r.ticket_id, 'Withdrawn by the requester in CampusTwin.');
end $$;

-- one of their own issued certificates' file: {key, store, name}; the app makes a short link
create or replace function public.my_certificate_file(p_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('key', ce.file_key, 'store', ce.file_store,
                            'name', replace(desk._cert_label(ce.kind), ' ', '-') || coalesce('-' || regexp_replace(ce.number, '[^A-Za-z0-9]+', '-', 'g'), ''))
    from public.certificate ce
   where ce.id = p_id and ce.status = 'issued' and ce.file_key is not null
     and ce.student_id in (select m.student_id from desk._cert_mine() m)
$$;

-- ------------------------------------------------------------ 5. Desk: the queue
create or replace function desk.cert_queue(p_org uuid, p_status text default 'open') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_camp bigint[];
begin
  if not desk.has_role(p_org, 'viewer') then raise exception 'Not allowed'; end if;
  v_camp := desk._cert_campuses(p_org);
  return jsonb_build_object(
    'can_work', desk.has_role(p_org, 'agent') and desk.writable(p_org),
    'campuses', cardinality(v_camp),
    'open', (select count(*) from desk.cert_request r where r.org_id = p_org and r.school_id = any (v_camp) and r.status in ('requested', 'in_progress')),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'ref', t.ref, 'campus', sc.name, 'student', st.full_name, 'admission_no', coalesce(st.university_reg_no, st.admission_no),
        'class', (select btrim(coalesce(cl.name, '') || ' ' || coalesce(se.name, '')) from public.student_enrollment e join public.section se on se.id = e.section_id
                   left join public.class cl on cl.id = se.class_id where e.student_id = st.id and e.status = 'active' order by e.academic_year_id desc, e.id desc limit 1),
        'student_status', st.status, 'kind', r.kind, 'label', desk._cert_label(r.kind), 'copies', r.copies, 'purpose', r.purpose,
        'filed_by', r.filed_by, 'status', r.status, 'fee', r.fee,
        'fee_status', case when r.bill_id is not null then (select b.status from fees.bill b where b.id = r.bill_id) end,
        'reply', r.reply, 'created_at', r.created_at, 'decided_at', r.decided_at,
        'certificate', (select jsonb_build_object('id', ce.id, 'number', ce.number, 'issued_on', ce.issued_on, 'has_file', ce.file_key is not null)
                          from public.certificate ce where ce.id = r.certificate_id),
        'has_tc', r.kind = 'transfer' and exists (select 1 from public.certificate ce where ce.student_id = r.student_id and ce.kind = 'transfer' and ce.status = 'issued'))
        order by r.created_at)
      from (select x.* from desk.cert_request x where x.org_id = p_org and x.school_id = any (v_camp)
              and case when p_status = 'done' then x.status in ('issued', 'rejected', 'withdrawn') else x.status in ('requested', 'in_progress') end
             order by x.created_at desc limit 300) r
      join public.student st on st.id = r.student_id join public.school sc on sc.id = r.school_id
      left join desk.ticket t on t.id = r.ticket_id), '[]'::jsonb));
end $$;

create or replace function desk.cert_start(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare r desk.cert_request := desk._cert_req(p_org, p_id, true);
begin
  if r.status <> 'requested' then raise exception 'This request is already %', replace(r.status, '_', ' '); end if;
  update desk.cert_request set status = 'in_progress', updated_at = now() where id = r.id;
  update desk.ticket set status = 'in_progress', assignee_id = coalesce(assignee_id, auth.uid()) where id = r.ticket_id and status = 'open';
end $$;

-- a fee for the certificate: a bill on the student where the campus keeps fees (CampusTwin or Eternity Finance)
create or replace function desk.cert_fee(p_org uuid, p_id bigint, p_amount numeric) returns bigint
language plpgsql security definer set search_path = '' as $$
declare r desk.cert_request := desk._cert_req(p_org, p_id, true); v_bill bigint; v_year bigint;
begin
  if r.status not in ('requested', 'in_progress') then raise exception 'This request is closed'; end if;
  if r.bill_id is not null then raise exception 'A fee is already billed for this request'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000 then raise exception 'Enter the fee in rupees'; end if;
  select y.id into v_year from public.academic_year y where y.school_id = r.school_id and y.is_current order by y.start_date desc limit 1;
  v_bill := public.ct_raise_bill(r.student_id, 'certificate', 'certificate', round(p_amount, 2), left(desk._cert_label(r.kind) || ' fee', 200),
                                 (now() at time zone 'Asia/Kolkata')::date + 7, 'cert:' || r.id, null, v_year, r.school_id);
  update desk.cert_request set fee = round(p_amount, 2), bill_id = v_bill, status = 'in_progress', updated_at = now() where id = r.id;
  update desk.ticket set status = 'in_progress', assignee_id = coalesce(assignee_id, auth.uid()) where id = r.ticket_id and status = 'open';
  return v_bill;
end $$;

-- issue: into the register, the request closed, the family told.
--   p_number empty: the register's own number (TC/2026/0001 ...); otherwise the office's number and date.
--   p_file_key: the prepared certificate in Desk's private store (desk/<org>/...), optional.
create or replace function desk.cert_issue(p_org uuid, p_id bigint, p_number text, p_issued_on date, p_file_key text, p_note text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare r desk.cert_request := desk._cert_req(p_org, p_id, true); v_cert bigint; v_no text := nullif(btrim(coalesce(p_number, '')), '');
  v_key text := nullif(btrim(coalesce(p_file_key, '')), ''); v_note text := left(nullif(btrim(coalesce(p_note, '')), ''), 300); v_label text := desk._cert_label(r.kind); v_num text;
begin
  if r.status not in ('requested', 'in_progress') then raise exception 'This request is closed'; end if;
  if v_key is not null and (char_length(v_key) > 400 or v_key !~ '^[A-Za-z0-9][A-Za-z0-9._/-]*$' or v_key like '%..%' or left(v_key, length('desk/' || p_org::text || '/')) <> 'desk/' || p_org::text || '/') then
    raise exception 'Upload the file again';
  end if;
  if v_no is not null and char_length(v_no) > 40 then raise exception 'The number is too long'; end if;
  if v_no is not null and p_issued_on is null then raise exception 'Enter the date of issue'; end if;
  if p_issued_on is not null and p_issued_on > (now() at time zone 'Asia/Kolkata')::date then raise exception 'The date of issue cannot be in the future'; end if;
  begin
    insert into public.certificate (school_id, student_id, kind, source, number, issued_on, content, file_key, file_store, issued_in,
                                    issued_by_user, issued_by_name, desk_org, request_id)
    values (r.school_id, r.student_id, r.kind, case when v_no is null then 'issued' else 'uploaded' end, v_no, p_issued_on,
            jsonb_build_object('copies', r.copies, 'purpose', r.purpose), v_key, case when v_key is null then 'campustwin' else 'desk' end, 'desk',
            auth.uid(), desk._cert_who(), p_org, r.id)
    returning id, number into v_cert, v_num;
  exception when unique_violation then
    if r.kind = 'transfer' and v_no is null then raise exception 'This student already has a transfer certificate from here. Type its number and date to record a duplicate.'; end if;
    raise exception 'This certificate number is already used';
  end;
  if v_key is not null then delete from desk.upload_note n where n.org_id = p_org and n.r2_key = v_key; end if;
  update desk.cert_request set status = 'issued', certificate_id = v_cert, reply = v_note, decided_by = auth.uid(), decided_at = now(), updated_at = now() where id = r.id;
  perform desk._cert_close(r.ticket_id, concat_ws(' ', v_label || coalesce(' ' || v_num, '') || ' is issued.',
    case when v_key is not null then 'You can download it in CampusTwin, under Certificates.' else 'Collect it from the office; it is also listed in CampusTwin, under Certificates.' end, v_note));
  begin
    perform public.notify_family(r.school_id, 'certificate_ready', 'cert:' || r.id, r.student_id, jsonb_build_object('certificate', v_label),
      'Certificate ready', v_label || ' is ready.' || case when v_key is not null then ' Open Certificates to download it.' else ' Collect it from the office.' end, '/dashboard/certificates');
  exception when others then null; end;
  begin
    if not public.is_higher_ed(r.school_id) then
      perform public.notify_safe(r.school_id, 'certificate_ready', 'cert:' || r.id || ':s', null, null, r.student_id, jsonb_build_object('certificate', v_label),
        'Certificate ready', v_label || ' is ready.', '/dashboard/certificates');
    end if;
  exception when others then null; end;
  return v_cert;
end $$;

create or replace function desk.cert_reject(p_org uuid, p_id bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare r desk.cert_request := desk._cert_req(p_org, p_id, true); v_why text := left(nullif(btrim(coalesce(p_reason, '')), ''), 300);
begin
  if r.status not in ('requested', 'in_progress') then raise exception 'This request is closed'; end if;
  if v_why is null then raise exception 'Say why it cannot be issued'; end if;
  update desk.cert_request set status = 'rejected', reply = v_why, decided_by = auth.uid(), decided_at = now(), updated_at = now() where id = r.id;
  perform desk._cert_close(r.ticket_id, desk._cert_label(r.kind) || ' cannot be issued: ' || v_why);
end $$;

-- ------------------------------------------------------------ 6. Desk: the register
create or replace function desk.cert_campuses(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not desk.has_role(p_org, 'viewer') then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'kinds', to_jsonb(desk._cert_kinds(desk._school_edition(s.id)))) order by s.name)
      from public.school s where s.id = any (desk._cert_campuses(p_org))), '[]'::jsonb) end
$$;

create or replace function desk.cert_register(p_org uuid, p_q text default null, p_limit int default 200) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_q text := nullif(btrim(coalesce(p_q, '')), '');
begin
  if not desk.has_role(p_org, 'viewer') then raise exception 'Not allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', ce.id, 'campus', sc.name, 'student', st.full_name, 'admission_no', coalesce(st.university_reg_no, st.admission_no), 'kind', ce.kind,
      'label', desk._cert_label(ce.kind), 'number', ce.number, 'issued_on', ce.issued_on, 'source', ce.source, 'status', ce.status,
      'cancel_reason', ce.cancel_reason, 'has_file', ce.file_key is not null, 'file_store', ce.file_store,
      'issued_by', coalesce(ce.issued_by_name, (select sf.full_name from public.staff sf where sf.id = ce.issued_by)), 'token', ce.verify_token) order by ce.issued_on desc, ce.id desc)
    from (select x.* from public.certificate x join public.student s2 on s2.id = x.student_id
           where x.school_id = any (desk._cert_campuses(p_org))
             and (v_q is null or s2.full_name ilike '%' || v_q || '%' or s2.admission_no ilike v_q || '%' or coalesce(s2.university_reg_no, '') ilike v_q || '%' or coalesce(x.number, '') ilike '%' || v_q || '%')
           order by x.issued_on desc, x.id desc limit least(greatest(coalesce(p_limit, 200), 1), 1000)) ce
    join public.student st on st.id = ce.student_id join public.school sc on sc.id = ce.school_id), '[]'::jsonb);
end $$;

create or replace function desk._cert_student(p_org uuid, p_school bigint, p_no text) returns bigint
language sql stable security definer set search_path = '' as $$
  select st.id from public.student st
   where st.school_id = p_school and p_school = any (desk._cert_campuses(p_org))
     and (upper(st.admission_no) = upper(btrim(p_no)) or upper(coalesce(st.university_reg_no, '')) = upper(btrim(p_no)))
   order by (upper(st.admission_no) = upper(btrim(p_no))) desc, st.id limit 1
$$;

-- a certificate made outside (an old one, or one issued on paper): with its number, date and optionally its file
create or replace function desk.cert_record(p_org uuid, p_school bigint, p_admission_no text, p_kind text, p_number text, p_issued_on date, p_file_key text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_stu bigint; v bigint; v_key text := nullif(btrim(coalesce(p_file_key, '')), '');
begin
  if not desk.has_role(p_org, 'agent') then raise exception 'Not allowed'; end if;
  if not desk.writable(p_org) then raise exception 'This help desk is read-only now'; end if;
  if not (p_school = any (desk._cert_campuses(p_org))) then raise exception 'Choose one of your campuses'; end if;
  v_stu := desk._cert_student(p_org, p_school, p_admission_no);
  if v_stu is null then raise exception 'No student with that admission number at this campus'; end if;
  if p_kind is null or not (p_kind = any (desk._cert_kinds(desk._school_edition(p_school)))) then raise exception 'Choose the certificate'; end if;
  if p_issued_on is null or p_issued_on > (now() at time zone 'Asia/Kolkata')::date then raise exception 'Enter the date it was issued'; end if;
  if v_key is not null and (char_length(v_key) > 400 or v_key !~ '^[A-Za-z0-9][A-Za-z0-9._/-]*$' or v_key like '%..%' or left(v_key, length('desk/' || p_org::text || '/')) <> 'desk/' || p_org::text || '/') then
    raise exception 'Upload the file again';
  end if;
  begin
    insert into public.certificate (school_id, student_id, kind, source, number, issued_on, content, file_key, file_store, issued_in, issued_by_user, issued_by_name, desk_org)
    values (p_school, v_stu, p_kind, case when v_key is null then 'imported' else 'uploaded' end, left(nullif(btrim(coalesce(p_number, '')), ''), 40), p_issued_on, '{}',
            v_key, case when v_key is null then 'campustwin' else 'desk' end, 'desk', auth.uid(), desk._cert_who(), p_org)
    returning id into v;
  exception when unique_violation then raise exception 'This certificate number is already used';
  end;
  if v_key is not null then delete from desk.upload_note n where n.org_id = p_org and n.r2_key = v_key; end if;
  return v;
end $$;

-- the old register: rows [{admission_no, kind, number, issued_on}]; returns {added, skipped: [...], unknown: [...]}
create or replace function desk.cert_import(p_org uuid, p_school bigint, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare x jsonb; v_stu bigint; n int := 0; v_skip text[] := '{}'; v_unknown text[] := '{}'; v_kinds text[]; v_on date;
begin
  if not desk.has_role(p_org, 'agent') then raise exception 'Not allowed'; end if;
  if not desk.writable(p_org) then raise exception 'This help desk is read-only now'; end if;
  if not (p_school = any (desk._cert_campuses(p_org))) then raise exception 'Choose one of your campuses'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'There are no rows to import'; end if;
  if jsonb_array_length(p_rows) > 3000 then raise exception 'Import at most 3000 certificates at a time'; end if;
  v_kinds := desk._cert_kinds(desk._school_edition(p_school));
  for x in select * from jsonb_array_elements(p_rows) loop
    v_stu := desk._cert_student(p_org, p_school, x ->> 'admission_no');
    if v_stu is null then v_unknown := v_unknown || left(coalesce(x ->> 'admission_no', ''), 40); continue; end if;
    begin
      v_on := (x ->> 'issued_on')::date;
    exception when others then v_on := null; end;
    if not (coalesce(x ->> 'kind', '') = any (v_kinds)) or v_on is null or v_on > (now() at time zone 'Asia/Kolkata')::date then
      v_skip := v_skip || (coalesce(x ->> 'number', x ->> 'admission_no') || ' (kind or date not right)'); continue;
    end if;
    begin
      insert into public.certificate (school_id, student_id, kind, source, number, issued_on, content, issued_in, issued_by_user, issued_by_name, desk_org)
      values (p_school, v_stu, x ->> 'kind', 'imported', left(nullif(btrim(coalesce(x ->> 'number', '')), ''), 40), v_on, '{}', 'desk', auth.uid(), desk._cert_who(), p_org);
      n := n + 1;
    exception when unique_violation then v_skip := v_skip || (coalesce(x ->> 'number', '') || ' (already recorded)');
    end;
  end loop;
  return jsonb_build_object('added', n, 'skipped', to_jsonb(v_skip[1:200]), 'unknown', to_jsonb(v_unknown[1:200]));
end $$;

create or replace function desk.cert_cancel(p_org uuid, p_cert bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_why text := left(nullif(btrim(coalesce(p_reason, '')), ''), 300);
begin
  if not desk.has_role(p_org, 'agent') then raise exception 'Not allowed'; end if;
  if not desk.writable(p_org) then raise exception 'This help desk is read-only now'; end if;
  if v_why is null then raise exception 'Enter why the certificate is withdrawn'; end if;
  update public.certificate set status = 'cancelled', cancel_reason = v_why
   where id = p_cert and status = 'issued' and school_id = any (desk._cert_campuses(p_org));
  if not found then raise exception 'Certificate not found'; end if;
end $$;

-- the file of a certificate, for an agent to open: {key, store}
create or replace function desk.cert_file(p_org uuid, p_cert bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when desk.has_role(p_org, 'viewer') then (
    select jsonb_build_object('key', ce.file_key, 'store', ce.file_store, 'name', replace(desk._cert_label(ce.kind), ' ', '-') || coalesce('-' || regexp_replace(ce.number, '[^A-Za-z0-9]+', '-', 'g'), ''))
      from public.certificate ce where ce.id = p_cert and ce.file_key is not null and ce.school_id = any (desk._cert_campuses(p_org))) end
$$;

-- ------------------------------------------------------------ 7. grants
revoke all on function desk._cert_label(text), desk._cert_kinds(text), desk._cert_campuses(uuid), desk._cert_type(uuid), desk._cert_close(bigint, text),
  desk._cert_who(), desk._cert_req(uuid, bigint, boolean), desk._cert_mine(), desk._cert_student(uuid, bigint, text) from public, anon, authenticated;
revoke all on function public.cert_home(), public.cert_request_new(bigint, text, int, text, text), public.cert_request_withdraw(bigint), public.my_certificate_file(bigint),
  desk.cert_queue(uuid, text), desk.cert_start(uuid, bigint), desk.cert_fee(uuid, bigint, numeric), desk.cert_issue(uuid, bigint, text, date, text, text),
  desk.cert_reject(uuid, bigint, text), desk.cert_campuses(uuid), desk.cert_register(uuid, text, int), desk.cert_record(uuid, bigint, text, text, text, date, text),
  desk.cert_import(uuid, bigint, jsonb), desk.cert_cancel(uuid, bigint, text), desk.cert_file(uuid, bigint) from public, anon;
grant execute on function public.cert_home(), public.cert_request_new(bigint, text, int, text, text), public.cert_request_withdraw(bigint), public.my_certificate_file(bigint),
  desk.cert_queue(uuid, text), desk.cert_start(uuid, bigint), desk.cert_fee(uuid, bigint, numeric), desk.cert_issue(uuid, bigint, text, date, text, text),
  desk.cert_reject(uuid, bigint, text), desk.cert_campuses(uuid), desk.cert_register(uuid, text, int), desk.cert_record(uuid, bigint, text, text, text, date, text),
  desk.cert_import(uuid, bigint, jsonb), desk.cert_cancel(uuid, bigint, text), desk.cert_file(uuid, bigint) to authenticated;

notify pgrst, 'reload schema';
commit;
