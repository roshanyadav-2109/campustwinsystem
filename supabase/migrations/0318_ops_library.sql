-- 0318 Eternity Operations, package D (1 of 2): library branches.
--   * library_book / library_issue carry the library branch (ops_unit kind 'library'); rows with no branch (CampusTwin
--     inserts, old rows) fall to the campus "Main library" unit, so nothing goes missing.
--   * library_copy: one row per physical copy with a barcode and an RFID tag (unique per campus). Optional: a title
--     without copy rows works exactly as before (copies_total stays the source of availability for CampusTwin).
--   * library_rfid_import: each tag file loaded (rows ok / failed, first errors).
--   * library_visit: entry and exit log at the library door (scan a member card / type a code).
--   * library_rule: loan days, limits and fines per campus or per branch (the old library_setting is one global
--     row, id = 1, so it cannot hold one row per campus; it stays as the last fallback and is not changed).
--   * library_stock_check (+ library_stock_seen): stock verification by scanning copies on the shelves.
--   * issue / return / renew / fines / holds / door scan / tag import / stock check / move between branches through
--     SECURITY DEFINER functions that check the branch first.
-- Scope: branch staff (ops_unit_staff on the branch) read and work only their branch's copies, issues, holds, visits
-- and checks; the library head (ops head for library, the legacy librarian position, the office) sees every branch.
-- The catalogue itself (library_book) stays readable by everyone at the campus, as in CampusTwin (students search it).
-- CampusTwin's own policies and functions are not narrowed or redefined; only new permissive policies are added.
begin;

-- ============================================================ scope (A's contract, 0314)
-- read:  unit = any(app.my_ops_unit_ids('viewer'))  (branch staff of that branch; library heads, principal, office,
--        management, the librarian position see every branch)
-- write: app.ops_in_unit(unit, 'staff');  branch head: app.ops_in_unit(unit, 'head');  library head: app.ops_manages('library')
-- old rows and CampusTwin inserts without a branch: app.ops_main_unit(school, 'library')

-- the staff id of the caller, or an error
create or replace function app._opsd_me() returns bigint
language plpgsql stable security definer set search_path = '' as $$
declare v bigint := app.my_staff_id();
begin
  if v is null then raise exception 'Sign in as a staff member'; end if;
  return v;
end $$;
revoke all on function app._opsd_me() from public, anon, authenticated;

-- ============================================================ columns on CampusTwin tables
alter table public.library_book  add column if not exists library_branch_id bigint references public.ops_unit(id) on delete set null;
alter table public.library_issue add column if not exists library_branch_id bigint references public.ops_unit(id) on delete set null;
alter table public.library_issue add column if not exists renewals int not null default 0;
alter table public.library_issue add column if not exists fine_waived boolean not null default false;
alter table public.library_issue add column if not exists fine_settled_at timestamptz;
alter table public.library_issue add column if not exists fine_settled_by bigint references public.staff(id) on delete set null;
create index if not exists idx_library_book_branch  on public.library_book (school_id, library_branch_id);
create index if not exists idx_library_issue_branch on public.library_issue (school_id, library_branch_id) where returned_on is null;
create index if not exists idx_library_issue_branch_all on public.library_issue (library_branch_id, issued_on desc);

-- ============================================================ copies (barcode / RFID)
create table if not exists public.library_copy (
  id              bigint generated always as identity primary key,
  school_id       bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  book_id         bigint not null references public.library_book(id) on delete cascade,
  branch_unit_id  bigint references public.ops_unit(id) on delete set null,
  copy_no         int not null check (copy_no between 1 and 9999),
  barcode         text check (barcode is null or char_length(barcode) between 1 and 64),
  rfid_tag        text check (rfid_tag is null or char_length(rfid_tag) between 4 and 64),
  status          text not null default 'available' check (status in ('available', 'issued', 'lost', 'repair', 'withdrawn')),
  note            text check (note is null or char_length(note) <= 200),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (book_id, copy_no)
);
create unique index if not exists uq_library_copy_rfid    on public.library_copy (school_id, rfid_tag) where rfid_tag is not null;
create unique index if not exists uq_library_copy_barcode on public.library_copy (school_id, barcode) where barcode is not null;
create index if not exists idx_library_copy_branch on public.library_copy (school_id, branch_unit_id);
alter table public.library_issue add column if not exists copy_id bigint references public.library_copy(id) on delete set null;
create index if not exists idx_library_issue_copy on public.library_issue (copy_id) where copy_id is not null;

-- ============================================================ rules, door log, imports, stock checks
create table if not exists public.library_rule (
  id                bigint generated always as identity primary key,
  school_id         bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  branch_unit_id    bigint references public.ops_unit(id) on delete cascade,     -- null = the whole campus
  loan_days_student int not null default 14 check (loan_days_student between 1 and 365),
  loan_days_staff   int not null default 30 check (loan_days_staff between 1 and 365),
  max_books_student int not null default 2  check (max_books_student between 0 and 50),
  max_books_staff   int not null default 5  check (max_books_staff between 0 and 50),
  fine_per_day      numeric(8,2) not null default 2 check (fine_per_day >= 0 and fine_per_day <= 1000),
  fine_cap          numeric(10,2) check (fine_cap is null or fine_cap >= 0),
  renewals_max      int not null default 1 check (renewals_max between 0 and 10),
  updated_at        timestamptz not null default now()
);
create unique index if not exists uq_library_rule on public.library_rule (school_id, coalesce(branch_unit_id, 0));

create table if not exists public.library_visit (
  id              bigint generated always as identity primary key,
  school_id       bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  branch_unit_id  bigint not null references public.ops_unit(id) on delete cascade,
  student_id      bigint references public.student(id) on delete cascade,
  staff_id        bigint references public.staff(id) on delete cascade,
  guest_name      text check (guest_name is null or char_length(guest_name) between 1 and 80),
  in_at           timestamptz not null default now(),
  out_at          timestamptz,
  source          text not null default 'scan' check (source in ('scan', 'manual')),
  by_staff        bigint references public.staff(id) on delete set null,
  check (num_nonnulls(student_id, staff_id, guest_name) = 1),
  check (out_at is null or out_at >= in_at)
);
create index if not exists idx_library_visit_branch on public.library_visit (school_id, branch_unit_id, in_at desc);
create index if not exists idx_library_visit_open on public.library_visit (branch_unit_id) where out_at is null;

create table if not exists public.library_rfid_import (
  id              bigint generated always as identity primary key,
  school_id       bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  branch_unit_id  bigint references public.ops_unit(id) on delete set null,
  file_name       text not null check (char_length(file_name) between 1 and 160),
  rows_total      int not null default 0,
  rows_ok         int not null default 0,
  rows_failed     int not null default 0,
  errors          jsonb not null default '[]'::jsonb,
  by_staff        bigint references public.staff(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index if not exists idx_library_rfid_import on public.library_rfid_import (school_id, created_at desc);

create table if not exists public.library_stock_check (
  id              bigint generated always as identity primary key,
  school_id       bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  branch_unit_id  bigint not null references public.ops_unit(id) on delete cascade,
  started_at      timestamptz not null default now(),
  closed_at       timestamptz,
  by_staff        bigint references public.staff(id) on delete set null,
  note            text check (note is null or char_length(note) <= 200),
  copies_expected int,
  copies_seen     int,
  copies_missing  int
);
create unique index if not exists uq_library_stock_check_open on public.library_stock_check (branch_unit_id) where closed_at is null;
create table if not exists public.library_stock_seen (
  check_id   bigint not null references public.library_stock_check(id) on delete cascade,
  copy_id    bigint not null references public.library_copy(id) on delete cascade,
  school_id  bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  seen_at    timestamptz not null default now(),
  primary key (check_id, copy_id)
);

-- ============================================================ triggers
-- book: no branch -> campus Main library; a branch must be a library unit of the same campus
create or replace function public.opsd_library_book_branch() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.library_branch_id is null then
    new.library_branch_id := app.ops_main_unit(new.school_id, 'library');
  elsif not exists (select 1 from public.ops_unit u where u.id = new.library_branch_id and u.school_id = new.school_id and u.kind = 'library') then
    raise exception 'That library branch is not at this campus';
  end if;
  return new;
end $$;
drop trigger if exists trg_opsd_library_book_branch on public.library_book;
create trigger trg_opsd_library_book_branch before insert or update of library_branch_id on public.library_book
  for each row execute function public.opsd_library_book_branch();

-- a book that moves takes its copies with it
create or replace function public.opsd_library_book_moved() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.library_copy set branch_unit_id = new.library_branch_id, updated_at = now()
   where book_id = new.id and branch_unit_id is distinct from new.library_branch_id;
  return null;
end $$;
drop trigger if exists trg_opsd_library_book_moved on public.library_book;
create trigger trg_opsd_library_book_moved after update of library_branch_id on public.library_book
  for each row when (old.library_branch_id is distinct from new.library_branch_id) execute function public.opsd_library_book_moved();

-- issue: the branch is the copy's / book's branch when it is lent (CampusTwin inserts included)
create or replace function public.opsd_library_issue_branch() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.copy_id is not null then
    if not exists (select 1 from public.library_copy c where c.id = new.copy_id and c.book_id = new.book_id) then
      raise exception 'That copy is not of this book';
    end if;
  end if;
  if tg_op = 'INSERT' or new.library_branch_id is null then
    select coalesce(c.branch_unit_id, b.library_branch_id) into new.library_branch_id
      from public.library_book b left join public.library_copy c on c.id = new.copy_id where b.id = new.book_id;
  end if;
  return new;
end $$;
drop trigger if exists trg_opsd_library_issue_branch on public.library_issue;
create trigger trg_opsd_library_issue_branch before insert or update of copy_id, book_id on public.library_issue
  for each row execute function public.opsd_library_issue_branch();

-- copy: campus and branch come from the book; tags are kept upper case; copies_total never below the copies on file
create or replace function public.opsd_library_copy_fill() returns trigger
language plpgsql security definer set search_path = '' as $$
declare b record;
begin
  select id, school_id, library_branch_id into b from public.library_book where id = new.book_id;
  if b.id is null then raise exception 'Unknown book'; end if;
  if tg_op = 'UPDATE' and new.book_id <> old.book_id then raise exception 'A copy cannot move to another title'; end if;
  new.school_id := b.school_id;
  new.branch_unit_id := b.library_branch_id;
  new.rfid_tag := nullif(upper(regexp_replace(coalesce(new.rfid_tag, ''), '\s', '', 'g')), '');
  new.barcode := nullif(trim(coalesce(new.barcode, '')), '');
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists trg_opsd_library_copy_fill on public.library_copy;
create trigger trg_opsd_library_copy_fill before insert or update on public.library_copy
  for each row execute function public.opsd_library_copy_fill();

create or replace function public.opsd_library_copy_total() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.library_book b set copies_total = x.n
    from (select c.book_id, count(*)::int n from public.library_copy c
           where c.book_id in (select distinct book_id from new_rows) and c.status <> 'withdrawn' group by c.book_id) x
   where b.id = x.book_id and b.copies_total < x.n;
  return null;
end $$;
drop trigger if exists trg_opsd_library_copy_total on public.library_copy;
create trigger trg_opsd_library_copy_total after insert on public.library_copy
  referencing new table as new_rows for each statement execute function public.opsd_library_copy_total();

-- ============================================================ backfill (old rows -> campus Main library)
select set_config('audit.quiet', 'on', true);
update public.library_book b set library_branch_id = app.ops_main_unit(b.school_id, 'library') where b.library_branch_id is null;
update public.library_issue i set library_branch_id = b.library_branch_id
  from public.library_book b where b.id = i.book_id and i.library_branch_id is null;
select set_config('audit.quiet', 'off', true);

-- ============================================================ row security
do $$ declare t text; begin
  foreach t in array array['library_copy', 'library_rule', 'library_visit', 'library_rfid_import', 'library_stock_check', 'library_stock_seen'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on public.%I', t);
    execute format('create policy tenant_isolation on public.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('revoke all on public.%I from anon, public', t);
    execute format('revoke all on public.%I from authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
-- copies: branch staff add and edit their branch's copies directly; everything else goes through the functions below
grant insert (book_id, copy_no, barcode, rfid_tag, status, note), update (barcode, rfid_tag, status, note) on public.library_copy to authenticated;

drop policy if exists opsd_read on public.library_copy;
create policy opsd_read on public.library_copy for select to authenticated using (branch_unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]));
drop policy if exists opsd_insert on public.library_copy;
create policy opsd_insert on public.library_copy for insert to authenticated with check (branch_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]));
drop policy if exists opsd_update on public.library_copy;
create policy opsd_update on public.library_copy for update to authenticated
  using (branch_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[])) with check (branch_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]));

drop policy if exists opsd_read on public.library_rule;
create policy opsd_read on public.library_rule for select to authenticated
  using (branch_unit_id is null or branch_unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]));
drop policy if exists opsd_read on public.library_visit;
create policy opsd_read on public.library_visit for select to authenticated using (branch_unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]));
drop policy if exists opsd_read on public.library_rfid_import;
create policy opsd_read on public.library_rfid_import for select to authenticated using (branch_unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]));
drop policy if exists opsd_read on public.library_stock_check;
create policy opsd_read on public.library_stock_check for select to authenticated using (branch_unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]));
drop policy if exists opsd_read on public.library_stock_seen;
create policy opsd_read on public.library_stock_seen for select to authenticated
  using (check_id in (select c.id from public.library_stock_check c where c.branch_unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[])));

-- CampusTwin tables: branch staff see and edit their branch (added, permissive; the old policies stay as they are)
drop policy if exists opsd_branch_insert on public.library_book;
create policy opsd_branch_insert on public.library_book for insert to authenticated
  with check (library_branch_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]));
drop policy if exists opsd_branch_update on public.library_book;
create policy opsd_branch_update on public.library_book for update to authenticated
  using (library_branch_id = any ((select app.my_ops_unit_ids('staff'))::bigint[])) with check (library_branch_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]));
drop policy if exists opsd_branch_read on public.library_issue;
create policy opsd_branch_read on public.library_issue for select to authenticated
  using (library_branch_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]));
drop policy if exists opsd_branch_read on public.library_hold;
create policy opsd_branch_read on public.library_hold for select to authenticated
  using (book_id in (select b.id from public.library_book b where b.library_branch_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[])));

-- audit trail (CampusTwin's change log + access events) on every new table
select app.ops_audit_attach('public.library_copy'), app.ops_audit_attach('public.library_rule'), app.ops_audit_attach('public.library_visit'),
       app.ops_audit_attach('public.library_rfid_import'), app.ops_audit_attach('public.library_stock_check'), app.ops_audit_attach('public.library_stock_seen');

-- ============================================================ functions
-- loan rules for a branch: branch rule, else campus rule, else the old single settings row (only if it is this
-- campus's), else defaults
create or replace function app.opsd_lib_rule(p_branch bigint)
returns table (loan_days_student int, loan_days_staff int, max_books_student int, max_books_staff int, fine_per_day numeric, fine_cap numeric, renewals_max int)
language sql stable security definer set search_path = '' as $$
  select * from (
    select r.loan_days_student, r.loan_days_staff, r.max_books_student, r.max_books_staff, r.fine_per_day, r.fine_cap, r.renewals_max
      from public.library_rule r where r.school_id = public.current_school_id() and (r.branch_unit_id = p_branch or r.branch_unit_id is null)
     order by r.branch_unit_id nulls last limit 1) x
  union all
  select s.loan_days_student, s.loan_days_staff, s.max_books_student, s.max_books_staff, s.fine_per_day, null::numeric, 1
    from public.library_setting s
   where s.school_id = public.current_school_id()
     and not exists (select 1 from public.library_rule r where r.school_id = public.current_school_id() and (r.branch_unit_id = p_branch or r.branch_unit_id is null))
  union all
  select 14, 30, 2, 5, 2::numeric, null::numeric, 1
   where not exists (select 1 from public.library_rule r where r.school_id = public.current_school_id() and (r.branch_unit_id = p_branch or r.branch_unit_id is null))
     and not exists (select 1 from public.library_setting s where s.school_id = public.current_school_id())
  limit 1;
$$;
revoke all on function app.opsd_lib_rule(bigint) from public, anon;
grant execute on function app.opsd_lib_rule(bigint) to authenticated;

-- What a scanned or typed code is: a copy (RFID tag / barcode), a title (accession number), a member
-- (student admission number or ID card QR, staff employee code). Library staff only.
create or replace function public.ops_lib_lookup(p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); c text := trim(coalesce(p_code, '')); u text; r record; v_tok text;
begin
  if not exists (select 1 from public.ops_unit u where u.kind = 'library' and u.id = any(app.my_ops_unit_ids('staff'))) then raise exception 'Only library staff can scan here'; end if;
  if c = '' or char_length(c) > 300 then return jsonb_build_object('kind', 'none'); end if;
  u := upper(regexp_replace(c, '\s', '', 'g'));
  select cp.id, cp.book_id, cp.copy_no, cp.status, cp.branch_unit_id, b.title, b.author, b.accession_no into r
    from public.library_copy cp join public.library_book b on b.id = cp.book_id
   where cp.school_id = v_school and (cp.rfid_tag = u or cp.barcode = c) limit 1;
  if r.id is not null then
    return jsonb_build_object('kind', 'copy', 'copy_id', r.id, 'book_id', r.book_id, 'copy_no', r.copy_no, 'status', r.status, 'branch', r.branch_unit_id,
      'title', r.title, 'author', r.author, 'accession_no', r.accession_no,
      'issue_id', (select i.id from public.library_issue i where i.copy_id = r.id and i.returned_on is null limit 1));
  end if;
  select b.id, b.title, b.author, b.accession_no, b.library_branch_id into r from public.library_book b
   where b.school_id = v_school and b.accession_no = c limit 1;
  if r.id is not null then
    return jsonb_build_object('kind', 'book', 'book_id', r.id, 'title', r.title, 'author', r.author, 'accession_no', r.accession_no, 'branch', r.library_branch_id);
  end if;
  v_tok := lower(regexp_replace(c, '^.*/verify/', ''));
  select s.id, s.full_name, s.admission_no into r from public.student s
   where s.school_id = v_school and s.status = 'active'
     and (s.admission_no = c or (v_tok ~ '^[a-f0-9]{32,64}$' and s.id = (select k.student_id from public.id_card k where k.verify_token = v_tok and k.status = 'active' and k.school_id = v_school)))
   limit 1;
  if r.id is not null then return jsonb_build_object('kind', 'member', 'member_kind', 'student', 'id', r.id, 'name', r.full_name, 'detail', 'Adm. no ' || r.admission_no); end if;
  select s.id, s.full_name, s.employee_code into r from public.staff s
   where s.school_id = v_school and s.employee_code = c and s.left_on is null limit 1;
  if r.id is not null then return jsonb_build_object('kind', 'member', 'member_kind', 'staff', 'id', r.id, 'name', r.full_name, 'detail', 'Staff ' || r.employee_code); end if;
  return jsonb_build_object('kind', 'none');
end $$;

-- Lend a book. p_code is a copy tag / barcode or an accession number. Checks the branch, the member, the limit,
-- overdue books and free copies (copies kept for someone else's ready hold are not free); a ready hold of this
-- student is marked collected.
create or replace function public.ops_lib_issue(p_branch bigint, p_member_kind text, p_member_id bigint, p_code text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_me bigint; k record; bk record; rl record; v_open int; v_free int; v_due date; v_id bigint;
  v_today date := (now() at time zone 'Asia/Kolkata')::date; c text := trim(coalesce(p_code, ''));
begin
  if not app.ops_in_unit(p_branch, 'staff') then raise exception 'You do not work at this library branch'; end if;
  v_me := app._opsd_me();
  if p_member_kind not in ('student', 'staff') or p_member_id is null then raise exception 'Choose a member first'; end if;
  if p_member_kind = 'student' and not exists (select 1 from public.student s where s.id = p_member_id and s.school_id = v_school and s.status = 'active') then raise exception 'That student is not active here'; end if;
  if p_member_kind = 'staff' and not exists (select 1 from public.staff s where s.id = p_member_id and s.school_id = v_school and s.left_on is null) then raise exception 'That staff member is not here'; end if;
  select x.* into k from public.library_copy x where x.school_id = v_school and (x.rfid_tag = upper(regexp_replace(c, '\s', '', 'g')) or x.barcode = c) limit 1;
  select y.* into bk from public.library_book y where y.school_id = v_school and y.id = coalesce(k.book_id, (select x.id from public.library_book x where x.school_id = v_school and x.accession_no = c)) for update;
  if bk.id is null then raise exception 'No copy or book has this code'; end if;
  if not bk.is_active then raise exception 'This book is withdrawn from the catalogue'; end if;
  if coalesce(k.branch_unit_id, bk.library_branch_id) <> p_branch then raise exception 'This copy belongs to another branch'; end if;
  if k.id is not null and k.status <> 'available' then raise exception 'This copy is marked %', k.status; end if;
  select * into rl from app.opsd_lib_rule(p_branch);
  if exists (select 1 from public.library_issue i where i.returned_on is null and i.due_on < v_today and i.school_id = v_school
              and ((p_member_kind = 'student' and i.student_id = p_member_id) or (p_member_kind = 'staff' and i.staff_id = p_member_id))) then
    raise exception 'This member has an overdue book. It must be returned first';
  end if;
  select count(*) into v_open from public.library_issue i where i.returned_on is null and i.school_id = v_school
     and ((p_member_kind = 'student' and i.student_id = p_member_id) or (p_member_kind = 'staff' and i.staff_id = p_member_id));
  if v_open >= (case p_member_kind when 'student' then rl.max_books_student else rl.max_books_staff end) then raise exception 'This member already has % books (the limit)', v_open; end if;
  select bk.copies_total - (select count(*) from public.library_issue i where i.book_id = bk.id and i.returned_on is null)
         - (select count(*) from public.library_hold h where h.book_id = bk.id and h.status = 'ready' and not (p_member_kind = 'student' and h.student_id = p_member_id))
    into v_free;
  if v_free <= 0 then raise exception 'No copy of this book is free (all out or kept for a reservation)'; end if;
  if k.id is not null and exists (select 1 from public.library_issue i where i.copy_id = k.id and i.returned_on is null) then raise exception 'This copy is already out'; end if;
  v_due := v_today + case p_member_kind when 'student' then rl.loan_days_student else rl.loan_days_staff end;
  insert into public.library_issue (school_id, book_id, copy_id, student_id, staff_id, issued_on, due_on, issued_by, note)
  values (v_school, bk.id, k.id, case when p_member_kind = 'student' then p_member_id end, case when p_member_kind = 'staff' then p_member_id end,
          v_today, v_due, v_me, left(nullif(trim(coalesce(p_note, '')), ''), 300))
  returning id into v_id;
  if k.id is not null then update public.library_copy set status = 'issued' where id = k.id; end if;
  if p_member_kind = 'student' then
    update public.library_hold set status = 'collected' where book_id = bk.id and student_id = p_member_id and status in ('ready', 'waiting');
  end if;
  return jsonb_build_object('issue_id', v_id, 'due_on', v_due, 'title', bk.title, 'copy_no', k.copy_no);
end $$;

-- Take a book back (by the issue, or by scanning the copy). The fine is worked out here.
create or replace function public.ops_lib_return(p_issue bigint default null, p_code text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_me bigint; i record; rl record; v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_late int; v_fine numeric; c text := trim(coalesce(p_code, ''));
begin
  v_me := app._opsd_me();
  if p_issue is null and c <> '' then
    select x.id into p_issue from public.library_issue x join public.library_copy cp on cp.id = x.copy_id
     where cp.school_id = v_school and (cp.rfid_tag = upper(regexp_replace(c, '\s', '', 'g')) or cp.barcode = c) and x.returned_on is null limit 1;
    if p_issue is null then raise exception 'This copy is not out'; end if;
  end if;
  select x.*, b.title, b.library_branch_id book_branch into i from public.library_issue x join public.library_book b on b.id = x.book_id
   where x.id = p_issue and x.school_id = v_school for update of x;
  if i.id is null then raise exception 'Unknown loan'; end if;
  if i.returned_on is not null then raise exception 'Already returned'; end if;
  if not (app.ops_in_unit(i.library_branch_id, 'staff') or app.ops_in_unit(i.book_branch, 'staff')) then raise exception 'This book was lent by another branch'; end if;
  select * into rl from app.opsd_lib_rule(i.library_branch_id);
  v_late := greatest(v_today - i.due_on, 0);
  v_fine := v_late * rl.fine_per_day;
  if rl.fine_cap is not null then v_fine := least(v_fine, rl.fine_cap); end if;
  update public.library_issue set returned_on = v_today, returned_to = v_me, fine_amount = v_fine, fine_paid = (v_fine = 0) where id = i.id;
  if i.copy_id is not null then update public.library_copy set status = 'available' where id = i.copy_id and status = 'issued'; end if;
  return jsonb_build_object('issue_id', i.id, 'title', i.title, 'days_late', v_late, 'fine', v_fine,
    'member', coalesce((select full_name from public.student where id = i.student_id), (select full_name from public.staff where id = i.staff_id)),
    'hold_ready', exists (select 1 from public.library_hold h where h.book_id = i.book_id and h.status = 'ready' and h.ready_at > now() - interval '1 minute'));
end $$;

-- Renew: not when someone is waiting for the book, and only up to the renewals allowed.
create or replace function public.ops_lib_renew(p_issue bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i record; rl record; v_due date; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  perform app._opsd_me();
  select * into i from public.library_issue where id = p_issue and school_id = public.current_school_id() for update;
  if i.id is null or i.returned_on is not null then raise exception 'This loan is not open'; end if;
  if not app.ops_in_unit(i.library_branch_id, 'staff') then raise exception 'This book was lent by another branch'; end if;
  select * into rl from app.opsd_lib_rule(i.library_branch_id);
  if i.renewals >= rl.renewals_max then raise exception 'No more renewals allowed for this loan'; end if;
  if i.due_on < v_today then raise exception 'The book is overdue: take it back first (the fine is worked out then)'; end if;
  if exists (select 1 from public.library_hold h where h.book_id = i.book_id and h.status = 'waiting') then raise exception 'Someone is waiting for this book'; end if;
  v_due := v_today + case when i.student_id is not null then rl.loan_days_student else rl.loan_days_staff end;
  update public.library_issue set due_on = greatest(v_due, due_on), renewals = renewals + 1 where id = i.id;
  return jsonb_build_object('due_on', greatest(v_due, i.due_on));
end $$;

-- Fine: paid at the desk (branch staff) or waived (a branch head or the library head), with a note.
create or replace function public.ops_lib_fine(p_issue bigint, p_action text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare i record; v_me bigint;
begin
  v_me := app._opsd_me();
  if p_action not in ('paid', 'waived') then raise exception 'Unknown action'; end if;
  select * into i from public.library_issue where id = p_issue and school_id = public.current_school_id() for update;
  if i.id is null then raise exception 'Unknown loan'; end if;
  if i.returned_on is null or i.fine_amount <= 0 or i.fine_paid then raise exception 'There is no fine due on this loan'; end if;
  if not app.ops_in_unit(i.library_branch_id, case p_action when 'waived' then 'head' else 'staff' end) then
    raise exception '%', case p_action when 'waived' then 'Only the branch head or the library head can waive a fine' else 'This loan belongs to another branch' end;
  end if;
  if p_action = 'waived' and coalesce(trim(p_note), '') = '' then raise exception 'Write why the fine is waived'; end if;
  update public.library_issue set fine_paid = true, fine_waived = (p_action = 'waived'), fine_settled_at = now(), fine_settled_by = v_me,
         note = left(concat_ws(' | ', nullif(note, ''), case p_action when 'waived' then 'Fine waived: ' else 'Fine paid' || case when coalesce(trim(p_note), '') <> '' then ': ' else '' end end || coalesce(trim(p_note), '')), 300)
   where id = i.id;
  if p_action = 'waived' then
    perform app.ops_audit_write('library', i.library_branch_id, 'fine_waived', 'library_issue', i.id::text, 'Fine waived',
      jsonb_build_object('amount', i.fine_amount, 'note', left(trim(p_note), 200)));
  end if;
end $$;

-- Reservation queue at a branch: hand over (collected) or cancel.
create or replace function public.ops_lib_hold(p_id bigint, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare h record;
begin
  perform app._opsd_me();
  if p_action not in ('collected', 'cancelled') then raise exception 'Unknown action'; end if;
  select x.*, b.library_branch_id br into h from public.library_hold x join public.library_book b on b.id = x.book_id
   where x.id = p_id and x.school_id = public.current_school_id() for update of x;
  if h.id is null then raise exception 'Unknown reservation'; end if;
  if not app.ops_in_unit(h.br, 'staff') then raise exception 'This reservation is at another branch'; end if;
  if p_action = 'collected' and h.status <> 'ready' then raise exception 'Only a ready reservation can be handed over (lend the book at the desk)'; end if;
  if p_action = 'cancelled' and h.status not in ('waiting', 'ready') then raise exception 'This reservation is closed'; end if;
  update public.library_hold set status = p_action where id = h.id;
  if p_action = 'cancelled' and h.status = 'ready' then perform app.promote_hold(h.book_id); end if;
end $$;

-- Library door: scan a member card (or type the code) -> in, scan again -> out. Guests by name.
create or replace function public.ops_lib_door(p_branch bigint, p_code text default null, p_guest text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_me bigint; m jsonb; v_open bigint; v_kind text; v_id bigint;
begin
  if not app.ops_in_unit(p_branch, 'staff') then raise exception 'You do not work at this library branch'; end if;
  v_me := app._opsd_me();
  if coalesce(trim(p_guest), '') <> '' then
    insert into public.library_visit (school_id, branch_unit_id, guest_name, source, by_staff) values (v_school, p_branch, left(trim(p_guest), 80), 'manual', v_me);
    return jsonb_build_object('name', left(trim(p_guest), 80), 'direction', 'in');
  end if;
  m := public.ops_lib_lookup(p_code);
  if m ->> 'kind' <> 'member' then return jsonb_build_object('error', 'Not a member card'); end if;
  v_kind := m ->> 'member_kind'; v_id := (m ->> 'id')::bigint;
  select id into v_open from public.library_visit
   where branch_unit_id = p_branch and out_at is null and in_at > now() - interval '16 hours'
     and ((v_kind = 'student' and student_id = v_id) or (v_kind = 'staff' and staff_id = v_id))
   order by in_at desc limit 1 for update;
  if v_open is not null then
    update public.library_visit set out_at = now() where id = v_open;
    return jsonb_build_object('name', m ->> 'name', 'detail', m ->> 'detail', 'direction', 'out');
  end if;
  insert into public.library_visit (school_id, branch_unit_id, student_id, staff_id, source, by_staff)
  values (v_school, p_branch, case when v_kind = 'student' then v_id end, case when v_kind = 'staff' then v_id end, 'scan', v_me);
  return jsonb_build_object('name', m ->> 'name', 'detail', m ->> 'detail', 'direction', 'in');
end $$;

create or replace function public.ops_lib_door_out(p_visit bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v record;
begin
  perform app._opsd_me();
  select * into v from public.library_visit where id = p_visit and school_id = public.current_school_id() for update;
  if v.id is null or v.out_at is not null then raise exception 'Already out'; end if;
  if not app.ops_in_unit(v.branch_unit_id, 'staff') then raise exception 'This visit is at another branch'; end if;
  update public.library_visit set out_at = now() where id = v.id;
end $$;

-- RFID / barcode file import. p_rows: [{accession, tag, barcode, copy_no}] (tag or barcode needed). A row adds a
-- copy to the title with that accession number in the branch, or updates the copy with that copy number. Rows
-- with an unknown title, a title in another branch, a tag repeated in the file or already on another copy fail
-- and are listed; the rest are saved. Up to 5000 rows per file.
create or replace function public.ops_lib_rfid_import(p_branch bigint, p_file text, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_me bigint; v_total int; v_ok int; v_bad int; v_err jsonb; v_id bigint;
begin
  if not app.ops_in_unit(p_branch, 'staff') then raise exception 'You do not work at this library branch'; end if;
  v_me := app._opsd_me();
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'No rows'; end if;
  v_total := jsonb_array_length(p_rows);
  if v_total = 0 then raise exception 'The file has no rows'; end if;
  if v_total > 5000 then raise exception 'Up to 5000 rows per file'; end if;
  create temp table if not exists opsd_tag_rows (n int, acc text, tag text, bc text, cn int, book_id bigint, copy_id bigint, err text) on commit drop;
  delete from opsd_tag_rows where true;
  insert into opsd_tag_rows (n, acc, tag, bc, cn)
  select o::int, left(trim(coalesce(x ->> 'accession', '')), 60),
         nullif(left(upper(regexp_replace(coalesce(x ->> 'tag', ''), '\s', '', 'g')), 64), ''),
         nullif(left(trim(coalesce(x ->> 'barcode', '')), 64), ''),
         case when coalesce(x ->> 'copy_no', '') ~ '^\d{1,4}$' then (x ->> 'copy_no')::int end
    from jsonb_array_elements(p_rows) with ordinality t(x, o);
  update opsd_tag_rows r set book_id = b.id, err = case when b.library_branch_id <> p_branch then 'Title is in another branch' end
    from public.library_book b where b.school_id = v_school and b.accession_no = r.acc;
  update opsd_tag_rows set err = 'No title with this accession number' where book_id is null and err is null;
  update opsd_tag_rows set err = 'Give a tag or a barcode' where err is null and tag is null and bc is null;
  update opsd_tag_rows set err = 'Tag is too short' where err is null and tag is not null and char_length(tag) < 4;
  update opsd_tag_rows r set err = 'Tag appears twice in the file' where err is null and r.tag is not null
     and exists (select 1 from opsd_tag_rows z where z.tag = r.tag and z.n < r.n);
  update opsd_tag_rows r set err = 'Barcode appears twice in the file' where err is null and r.bc is not null
     and exists (select 1 from opsd_tag_rows z where z.bc = r.bc and z.n < r.n);
  update opsd_tag_rows r set copy_id = c.id from public.library_copy c where r.err is null and r.cn is not null and c.book_id = r.book_id and c.copy_no = r.cn;
  update opsd_tag_rows r set err = 'Tag is already on another copy' where err is null and r.tag is not null
     and exists (select 1 from public.library_copy c where c.school_id = v_school and c.rfid_tag = r.tag and c.id is distinct from r.copy_id);
  update opsd_tag_rows r set err = 'Barcode is already on another copy' where err is null and r.bc is not null
     and exists (select 1 from public.library_copy c where c.school_id = v_school and c.barcode = r.bc and c.id is distinct from r.copy_id);
  -- the same copy twice in the file
  update opsd_tag_rows r set err = 'Copy number appears twice in the file' where err is null and r.cn is not null
     and exists (select 1 from opsd_tag_rows z where z.err is null and z.book_id = r.book_id and z.cn = r.cn and z.n < r.n);

  update public.library_copy c set rfid_tag = coalesce(r.tag, c.rfid_tag), barcode = coalesce(r.bc, c.barcode)
    from opsd_tag_rows r where r.err is null and r.copy_id = c.id;
  -- new copies without a copy number get the next free numbers of their title
  update opsd_tag_rows r set cn = q.base + q.rn
    from (select r2.n, row_number() over (partition by r2.book_id order by r2.n)::int rn,
                 greatest(coalesce((select max(c.copy_no) from public.library_copy c where c.book_id = r2.book_id), 0),
                          coalesce((select max(z.cn) from opsd_tag_rows z where z.book_id = r2.book_id and z.err is null and z.cn is not null), 0)) base
            from opsd_tag_rows r2 where r2.err is null and r2.copy_id is null and r2.cn is null) q
   where q.n = r.n;
  update opsd_tag_rows set err = 'Too many copies of this title' where err is null and cn > 9999;
  insert into public.library_copy (school_id, book_id, copy_no, rfid_tag, barcode)
  select v_school, r.book_id, r.cn, r.tag, r.bc from opsd_tag_rows r where r.err is null and r.copy_id is null;
  select count(*) filter (where err is null), count(*) filter (where err is not null),
         coalesce(jsonb_agg(jsonb_build_object('row', n, 'accession', acc, 'tag', tag, 'error', err) order by n) filter (where err is not null), '[]'::jsonb)
    into v_ok, v_bad, v_err from opsd_tag_rows;
  v_err := coalesce((select jsonb_agg(e) from (select e from jsonb_array_elements(v_err) e limit 200) q), '[]'::jsonb);
  insert into public.library_rfid_import (school_id, branch_unit_id, file_name, rows_total, rows_ok, rows_failed, errors, by_staff)
  values (v_school, p_branch, left(coalesce(nullif(trim(p_file), ''), 'file'), 160), v_total, v_ok, v_bad, v_err, v_me) returning id into v_id;
  return jsonb_build_object('import_id', v_id, 'ok', v_ok, 'failed', v_bad, 'errors', v_err);
end $$;

-- Stock check: start one per branch, scan copies on the shelf, close it (missing = copies of the branch that are
-- neither seen nor out on loan nor already lost / withdrawn). The head may mark the missing ones lost.
create or replace function public.ops_lib_check_start(p_branch bigint, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  if not app.ops_in_unit(p_branch, 'staff') then raise exception 'You do not work at this library branch'; end if;
  if exists (select 1 from public.library_stock_check where branch_unit_id = p_branch and closed_at is null) then raise exception 'A stock check is already open at this branch'; end if;
  insert into public.library_stock_check (school_id, branch_unit_id, by_staff, note, copies_expected)
  values (public.current_school_id(), p_branch, app._opsd_me(), left(nullif(trim(coalesce(p_note, '')), ''), 200),
          (select count(*) from public.library_copy c where c.branch_unit_id = p_branch and c.status in ('available', 'repair')))
  returning id into v;
  return v;
end $$;

create or replace function public.ops_lib_check_scan(p_check bigint, p_codes text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k record; v_new int; v_unknown int; v_other int;
begin
  select * into k from public.library_stock_check where id = p_check and school_id = public.current_school_id();
  if k.id is null or k.closed_at is not null then raise exception 'This stock check is closed'; end if;
  if not app.ops_in_unit(k.branch_unit_id, 'staff') then raise exception 'You do not work at this library branch'; end if;
  if cardinality(p_codes) > 2000 then raise exception 'Up to 2000 codes at a time'; end if;
  with codes as (select distinct trim(x) raw, upper(regexp_replace(x, '\s', '', 'g')) up from unnest(p_codes) x where trim(coalesce(x, '')) <> ''),
       hit as (select c.id, c.branch_unit_id, codes.raw from codes left join public.library_copy c on c.school_id = k.school_id and (c.rfid_tag = codes.up or c.barcode = codes.raw)),
       ins as (insert into public.library_stock_seen (check_id, copy_id, school_id)
               select p_check, h.id, k.school_id from hit h where h.id is not null and h.branch_unit_id = k.branch_unit_id
               on conflict do nothing returning 1)
  select (select count(*) from ins), (select count(*) from hit where id is null), (select count(*) from hit where id is not null and branch_unit_id is distinct from k.branch_unit_id)
    into v_new, v_unknown, v_other;
  return jsonb_build_object('added', v_new, 'unknown', v_unknown, 'other_branch', v_other,
    'seen', (select count(*) from public.library_stock_seen where check_id = p_check));
end $$;

create or replace function public.ops_lib_check_close(p_check bigint, p_mark_lost boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k record; v_seen int; v_missing int;
begin
  select * into k from public.library_stock_check where id = p_check and school_id = public.current_school_id() for update;
  if k.id is null or k.closed_at is not null then raise exception 'This stock check is closed'; end if;
  if not app.ops_in_unit(k.branch_unit_id, case when p_mark_lost then 'head' else 'staff' end) then raise exception 'Only the branch head or the library head can mark copies lost'; end if;
  select count(*) into v_seen from public.library_stock_seen where check_id = p_check;
  select count(*) into v_missing from public.library_copy c
   where c.branch_unit_id = k.branch_unit_id and c.status in ('available', 'repair')
     and not exists (select 1 from public.library_stock_seen s where s.check_id = p_check and s.copy_id = c.id);
  if p_mark_lost then
    update public.library_copy c set status = 'lost', note = left('Missing in stock check ' || to_char(now() at time zone 'Asia/Kolkata', 'DD Mon YYYY'), 200)
     where c.branch_unit_id = k.branch_unit_id and c.status in ('available', 'repair')
       and not exists (select 1 from public.library_stock_seen s where s.check_id = p_check and s.copy_id = c.id);
  end if;
  update public.library_stock_check set closed_at = now(), copies_seen = v_seen, copies_missing = v_missing where id = k.id;
  if p_mark_lost and v_missing > 0 then
    perform app.ops_audit_write('library', k.branch_unit_id, 'copies_marked_lost', 'library_stock_check', k.id::text, 'Copies marked lost', jsonb_build_object('count', v_missing));
  end if;
  return jsonb_build_object('seen', v_seen, 'missing', v_missing);
end $$;

-- Missing copies of a check (open or closed), for the report.
create or replace function public.ops_lib_check_missing(p_check bigint)
returns table (copy_id bigint, copy_no int, rfid_tag text, barcode text, title text, accession_no text, shelf text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.copy_no, c.rfid_tag, c.barcode, b.title, b.accession_no, b.shelf
    from public.library_stock_check k
    join public.library_copy c on c.branch_unit_id = k.branch_unit_id and (c.status in ('available', 'repair') or (k.closed_at is not null and c.status = 'lost'))
    join public.library_book b on b.id = c.book_id
   where k.id = p_check and k.school_id = public.current_school_id() and app.ops_in_unit(k.branch_unit_id, 'viewer')
     and not exists (select 1 from public.library_stock_seen s where s.check_id = k.id and s.copy_id = c.id)
   order by b.shelf nulls last, b.title, c.copy_no limit 2000;
$$;

-- Move a title (with its copies) to another branch: the library head only. Open loans stay with the lending branch.
create or replace function public.ops_lib_move_book(p_book bigint, p_to bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.ops_manages('library') then raise exception 'Only the library head moves books between branches'; end if;
  if not exists (select 1 from public.ops_unit u where u.id = p_to and u.kind = 'library' and u.school_id = public.current_school_id() and u.active) then raise exception 'Choose a library branch'; end if;
  update public.library_book set library_branch_id = p_to where id = p_book and school_id = public.current_school_id();
  if not found then raise exception 'Unknown book'; end if;
  perform app.ops_audit_write('library', p_to, 'book_moved', 'library_book', p_book::text, 'Book moved to another branch', null);
end $$;

-- Rules: the library head sets the campus rule; a branch head (or the library head) sets a branch rule.
create or replace function public.ops_lib_save_rule(p_branch bigint, p_loan_student int, p_loan_staff int, p_max_student int, p_max_staff int,
  p_fine numeric, p_cap numeric, p_renewals int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if p_branch is null and not app.ops_manages('library') then raise exception 'Only the library head sets the campus rules'; end if;
  if p_branch is not null and not app.ops_in_unit(p_branch, 'head') then raise exception 'Only the branch head or the library head sets branch rules'; end if;
  if p_branch is null then
    update public.library_rule set loan_days_student = p_loan_student, loan_days_staff = p_loan_staff, max_books_student = p_max_student, max_books_staff = p_max_staff,
           fine_per_day = p_fine, fine_cap = p_cap, renewals_max = p_renewals, updated_at = now()
     where school_id = v_school and branch_unit_id is null;
  else
    update public.library_rule set loan_days_student = p_loan_student, loan_days_staff = p_loan_staff, max_books_student = p_max_student, max_books_staff = p_max_staff,
           fine_per_day = p_fine, fine_cap = p_cap, renewals_max = p_renewals, updated_at = now()
     where school_id = v_school and branch_unit_id = p_branch;
  end if;
  if not found then
    insert into public.library_rule (school_id, branch_unit_id, loan_days_student, loan_days_staff, max_books_student, max_books_staff, fine_per_day, fine_cap, renewals_max)
    values (v_school, p_branch, p_loan_student, p_loan_staff, p_max_student, p_max_staff, p_fine, p_cap, p_renewals);
  end if;
end $$;

-- Remove a branch rule (the campus rule applies again).
create or replace function public.ops_lib_clear_rule(p_branch bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_branch is null or not app.ops_in_unit(p_branch, 'head') then raise exception 'Only the branch head or the library head'; end if;
  delete from public.library_rule where school_id = public.current_school_id() and branch_unit_id = p_branch;
end $$;

-- Figures for the library home, for the branches the caller sees (one branch, or all of them with p_branch null).
create or replace function public.ops_lib_summary(p_branch bigint default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  with br as (select x.id u from public.ops_unit x where x.kind = 'library' and x.school_id = public.current_school_id()
                and x.id = any(app.my_ops_unit_ids('viewer')) and (p_branch is null or x.id = p_branch)),
       today as (select (now() at time zone 'Asia/Kolkata')::date d)
  select jsonb_build_object(
    'titles',   (select count(*) from public.library_book b where b.library_branch_id in (select u from br) and b.is_active),
    'copies',   (select coalesce(sum(b.copies_total), 0) from public.library_book b where b.library_branch_id in (select u from br) and b.is_active),
    'tagged',   (select count(*) from public.library_copy c where c.branch_unit_id in (select u from br) and c.rfid_tag is not null),
    'out',      (select count(*) from public.library_issue i where i.library_branch_id in (select u from br) and i.returned_on is null),
    'overdue',  (select count(*) from public.library_issue i, today where i.library_branch_id in (select u from br) and i.returned_on is null and i.due_on < today.d),
    'fines_due',(select coalesce(sum(i.fine_amount), 0) from public.library_issue i where i.library_branch_id in (select u from br) and i.returned_on is not null and i.fine_amount > 0 and not i.fine_paid),
    'holds_waiting', (select count(*) from public.library_hold h join public.library_book b on b.id = h.book_id where b.library_branch_id in (select u from br) and h.status = 'waiting'),
    'holds_ready',   (select count(*) from public.library_hold h join public.library_book b on b.id = h.book_id where b.library_branch_id in (select u from br) and h.status = 'ready'),
    'inside',   (select count(*) from public.library_visit v where v.branch_unit_id in (select u from br) and v.out_at is null and v.in_at > now() - interval '16 hours'),
    'issued_today',   (select count(*) from public.library_issue i, today where i.library_branch_id in (select u from br) and i.issued_on = today.d),
    'returned_today', (select count(*) from public.library_issue i, today where i.library_branch_id in (select u from br) and i.returned_on = today.d),
    'visits_today',   (select count(*) from public.library_visit v, today where v.branch_unit_id in (select u from br) and (v.in_at at time zone 'Asia/Kolkata')::date = today.d))
  where public.current_school_id() is not null;
$$;

do $$ declare f text; begin
  foreach f in array array[
    'public.ops_lib_lookup(text)', 'public.ops_lib_issue(bigint, text, bigint, text, text)', 'public.ops_lib_return(bigint, text)',
    'public.ops_lib_renew(bigint)', 'public.ops_lib_fine(bigint, text, text)', 'public.ops_lib_hold(bigint, text)',
    'public.ops_lib_door(bigint, text, text)', 'public.ops_lib_door_out(bigint)', 'public.ops_lib_rfid_import(bigint, text, jsonb)',
    'public.ops_lib_check_start(bigint, text)', 'public.ops_lib_check_scan(bigint, text[])', 'public.ops_lib_check_close(bigint, boolean)',
    'public.ops_lib_check_missing(bigint)', 'public.ops_lib_move_book(bigint, bigint)',
    'public.ops_lib_save_rule(bigint, int, int, int, int, numeric, numeric, int)', 'public.ops_lib_clear_rule(bigint)', 'public.ops_lib_summary(bigint)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
revoke all on function public.opsd_library_book_branch() from public, anon, authenticated;
revoke all on function public.opsd_library_book_moved() from public, anon, authenticated;
revoke all on function public.opsd_library_issue_branch() from public, anon, authenticated;
revoke all on function public.opsd_library_copy_fill() from public, anon, authenticated;
revoke all on function public.opsd_library_copy_total() from public, anon, authenticated;

-- ============================================================ lists with names (branch staff cannot read student rows directly)
-- Members to pick at a desk: students (active) and staff of this campus, by name / admission number / employee code.
-- Library or gate / front desk staff only.
create or replace function public.ops_find_member(p_q text, p_students boolean default true, p_staff boolean default true)
returns table (kind text, id bigint, name text, detail text)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); t text := trim(translate(coalesce(p_q, ''), '%_\', ''));
begin
  if not exists (select 1 from public.ops_unit u where u.kind in ('library', 'gate') and u.school_id = v_school and u.id = any(app.my_ops_unit_ids('staff'))) then
    raise exception 'Only library, front desk or gate staff can look people up here';
  end if;
  if char_length(t) < 2 then return; end if;
  t := left(t, 60);
  return query
  (select 'student'::text, s.id, s.full_name,
          concat_ws(' · ', 'Adm. no ' || s.admission_no,
            (select cl.name || '-' || sec.name from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class cl on cl.id = sec.class_id
              where e.student_id = s.id and e.status = 'active' order by e.id desc limit 1))
     from public.student s
    where p_students and s.school_id = v_school and s.status = 'active' and (s.full_name ilike '%' || t || '%' or s.admission_no ilike t || '%')
    order by s.full_name limit 10)
  union all
  (select 'staff'::text, s.id, s.full_name, concat_ws(' · ', 'Staff', s.employee_code)
     from public.staff s
    where p_staff and s.school_id = v_school and s.left_on is null and (s.full_name ilike '%' || t || '%' or s.employee_code ilike t || '%')
    order by s.full_name limit 6);
end $$;

-- Loans of a branch (or every branch the caller sees): open, overdue, fines due, returned (last 60 days), or one member's.
create or replace function public.ops_lib_loans(p_branch bigint, p_view text default 'open', p_member_kind text default null, p_member_id bigint default null)
returns table (id bigint, book_id bigint, title text, accession_no text, copy_no int, member_kind text, member_id bigint, member_name text, member_detail text,
               issued_on date, due_on date, returned_on date, days_late int, fine_amount numeric, fine_paid boolean, fine_waived boolean, renewals int,
               branch_id bigint, branch text)
language sql stable security definer set search_path = '' as $$
  with today as (select (now() at time zone 'Asia/Kolkata')::date d)
  select i.id, i.book_id, b.title, b.accession_no, c.copy_no,
         case when i.student_id is not null then 'student' else 'staff' end, coalesce(i.student_id, i.staff_id),
         coalesce(st.full_name, sf.full_name), coalesce('Adm. no ' || st.admission_no, 'Staff'),
         i.issued_on, i.due_on, i.returned_on, greatest(coalesce(i.returned_on, today.d) - i.due_on, 0), i.fine_amount, i.fine_paid, i.fine_waived, i.renewals,
         i.library_branch_id, u.name
    from public.library_issue i cross join today
    join public.library_book b on b.id = i.book_id
    left join public.library_copy c on c.id = i.copy_id
    left join public.student st on st.id = i.student_id
    left join public.staff sf on sf.id = i.staff_id
    left join public.ops_unit u on u.id = i.library_branch_id
   where i.school_id = public.current_school_id()
     and i.library_branch_id = any(app.my_ops_unit_ids('viewer'))
     and (p_branch is null or i.library_branch_id = p_branch)
     and case coalesce(p_view, 'open')
           when 'open' then i.returned_on is null
           when 'overdue' then i.returned_on is null and i.due_on < today.d
           when 'fines' then i.returned_on is not null and i.fine_amount > 0 and not i.fine_paid
           when 'returned' then i.returned_on >= today.d - 60
           when 'member' then i.returned_on is null and ((p_member_kind = 'student' and i.student_id = p_member_id) or (p_member_kind = 'staff' and i.staff_id = p_member_id))
           else false end
   order by case when coalesce(p_view, 'open') = 'returned' then i.returned_on end desc nulls last, i.due_on, i.id
   limit 500;
$$;

-- One member at the issue desk: open loans at every branch (numbers only), overdue, fines due, the branch's limits.
create or replace function public.ops_lib_member(p_branch bigint, p_kind text, p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); rl record; v_name text; v_detail text; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not app.ops_in_unit(p_branch, 'staff') then raise exception 'You do not work at this library branch'; end if;
  if p_kind = 'student' then
    select s.full_name, 'Adm. no ' || s.admission_no into v_name, v_detail from public.student s where s.id = p_id and s.school_id = v_school;
  elsif p_kind = 'staff' then
    select s.full_name, concat_ws(' · ', 'Staff', s.employee_code) into v_name, v_detail from public.staff s where s.id = p_id and s.school_id = v_school;
  end if;
  if v_name is null then raise exception 'Unknown member'; end if;
  select * into rl from app.opsd_lib_rule(p_branch);
  return jsonb_build_object('kind', p_kind, 'id', p_id, 'name', v_name, 'detail', v_detail,
    'limit', case p_kind when 'student' then rl.max_books_student else rl.max_books_staff end,
    'loan_days', case p_kind when 'student' then rl.loan_days_student else rl.loan_days_staff end,
    'open', (select count(*) from public.library_issue i where i.school_id = v_school and i.returned_on is null and (case p_kind when 'student' then i.student_id else i.staff_id end) = p_id),
    'overdue', (select count(*) from public.library_issue i where i.school_id = v_school and i.returned_on is null and i.due_on < v_today and (case p_kind when 'student' then i.student_id else i.staff_id end) = p_id),
    'fines_due', (select coalesce(sum(i.fine_amount), 0) from public.library_issue i where i.school_id = v_school and i.returned_on is not null and i.fine_amount > 0 and not i.fine_paid
                    and (case p_kind when 'student' then i.student_id else i.staff_id end) = p_id),
    'ready_holds', (select coalesce(jsonb_agg(b.title), '[]'::jsonb) from public.library_hold h join public.library_book b on b.id = h.book_id
                     where p_kind = 'student' and h.student_id = p_id and h.status = 'ready' and b.library_branch_id = p_branch));
end $$;

-- Reservation queue of a branch, with the student's name.
create or replace function public.ops_lib_holds(p_branch bigint)
returns table (id bigint, book_id bigint, title text, accession_no text, student_id bigint, student_name text, admission_no text, status text, ready_at timestamptz, created_at timestamptz, place int)
language sql stable security definer set search_path = '' as $$
  select h.id, h.book_id, b.title, b.accession_no, h.student_id, s.full_name, s.admission_no, h.status, h.ready_at, h.created_at,
         (row_number() over (partition by h.book_id, h.status order by h.created_at))::int
    from public.library_hold h join public.library_book b on b.id = h.book_id join public.student s on s.id = h.student_id
   where h.school_id = public.current_school_id() and h.status in ('waiting', 'ready')
     and b.library_branch_id = any(app.my_ops_unit_ids('viewer')) and (p_branch is null or b.library_branch_id = p_branch)
   order by h.status desc, b.title, h.created_at limit 500;
$$;

-- Door log of a branch for a day, with names.
create or replace function public.ops_lib_visits(p_branch bigint, p_day date default null)
returns table (id bigint, name text, detail text, in_at timestamptz, out_at timestamptz, source text)
language sql stable security definer set search_path = '' as $$
  select v.id, coalesce(st.full_name, sf.full_name, v.guest_name),
         case when v.student_id is not null then 'Adm. no ' || st.admission_no when v.staff_id is not null then 'Staff' else 'Guest' end,
         v.in_at, v.out_at, v.source
    from public.library_visit v left join public.student st on st.id = v.student_id left join public.staff sf on sf.id = v.staff_id
   where v.school_id = public.current_school_id() and v.branch_unit_id = p_branch and v.branch_unit_id = any(app.my_ops_unit_ids('viewer'))
     and (v.in_at at time zone 'Asia/Kolkata')::date = coalesce(p_day, (now() at time zone 'Asia/Kolkata')::date)
   order by v.out_at is null desc, v.in_at desc limit 1000;
$$;

do $$ declare f text; begin
  foreach f in array array['public.ops_find_member(text, boolean, boolean)', 'public.ops_lib_loans(bigint, text, text, bigint)',
    'public.ops_lib_member(bigint, text, bigint)', 'public.ops_lib_holds(bigint)', 'public.ops_lib_visits(bigint, date)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- Catalogue of a branch with copies out / free and how many copies are tagged; p_q searches title, author, accession,
-- ISBN. 50 a page; total in every row.
create or replace function public.ops_lib_books(p_branch bigint, p_q text default null, p_offset int default 0, p_inactive boolean default false)
returns table (id bigint, accession_no text, title text, author text, publisher text, isbn text, category text, language text, shelf text,
               copies_total int, is_active boolean, copies_out int, copies_free int, copies_tagged int, branch_id bigint, total bigint)
language sql stable security definer set search_path = '' as $$
  with t as (select left(trim(translate(coalesce(p_q, ''), '%_\', '')), 60) q),
       f as (select b.* from public.library_book b, t
              where b.school_id = public.current_school_id() and b.library_branch_id = any(app.my_ops_unit_ids('viewer'))
                and (p_branch is null or b.library_branch_id = p_branch) and (p_inactive or b.is_active)
                and (t.q = '' or b.title ilike '%' || t.q || '%' or b.author ilike '%' || t.q || '%' or b.accession_no ilike t.q || '%' or b.isbn = t.q))
  select f.id, f.accession_no, f.title, f.author, f.publisher, f.isbn, f.category, f.language, f.shelf, f.copies_total, f.is_active,
         o.n::int, greatest(f.copies_total - o.n, 0)::int,
         (select count(*) from public.library_copy c where c.book_id = f.id and (c.rfid_tag is not null or c.barcode is not null))::int,
         f.library_branch_id, count(*) over ()
    from f cross join lateral (select count(*) n from public.library_issue i where i.book_id = f.id and i.returned_on is null) o
   order by f.title, f.accession_no
   offset greatest(coalesce(p_offset, 0), 0) limit 50;
$$;
revoke all on function public.ops_lib_books(bigint, text, int, boolean) from public, anon;
grant execute on function public.ops_lib_books(bigint, text, int, boolean) to authenticated;

-- The loan rules that apply at a branch (for the overview page; app.opsd_lib_rule is not reachable from the API).
create or replace function public.ops_lib_rule_of(p_branch bigint)
returns table (loan_days_student int, loan_days_staff int, max_books_student int, max_books_staff int, fine_per_day numeric, fine_cap numeric, renewals_max int)
language sql stable security definer set search_path = '' as $$
  select r.* from app.opsd_lib_rule(p_branch) r where app.ops_in_unit(p_branch, 'viewer');
$$;
revoke all on function public.ops_lib_rule_of(bigint) from public, anon;
grant execute on function public.ops_lib_rule_of(bigint) to authenticated;

-- ============================================================ follow-up (review)
-- A copy marked lost or withdrawn leaves the title's copy count (what CampusTwin shows as free and what a reservation
-- checks); a copy put back on the shelf counts again. Never below the copies out on loan.
create or replace function public.opsd_library_copy_status() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_gone_old boolean := old.status in ('lost', 'withdrawn'); v_gone_new boolean := new.status in ('lost', 'withdrawn');
begin
  if v_gone_new and not v_gone_old then
    update public.library_book b
       set copies_total = greatest(b.copies_total - 1, (select count(*) from public.library_issue i where i.book_id = b.id and i.returned_on is null))
     where b.id = new.book_id;
  elsif v_gone_old and not v_gone_new then
    update public.library_book b set copies_total = least(b.copies_total + 1, 9999) where b.id = new.book_id;
    perform app.promote_hold(new.book_id);
  end if;
  return null;
end $$;
revoke all on function public.opsd_library_copy_status() from public, anon, authenticated;
drop trigger if exists trg_opsd_library_copy_status on public.library_copy;
create trigger trg_opsd_library_copy_status after update of status on public.library_copy
  for each row when (old.status is distinct from new.status) execute function public.opsd_library_copy_status();

-- Library report: loans, fines and door visits per branch for a period (CSV export and the report page).
create or replace function public.ops_lib_report(p_branch bigint, p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = '' as $$
  with br as (select x.id from public.ops_unit x where x.kind = 'library' and x.school_id = public.current_school_id()
                and x.id = any(app.my_ops_unit_ids('viewer')) and (p_branch is null or x.id = p_branch)),
       f as (select (p_from::timestamp at time zone 'Asia/Kolkata') t0, ((p_to + 1)::timestamp at time zone 'Asia/Kolkata') t1)
  select jsonb_build_object(
    'issued', (select count(*) from public.library_issue i where i.library_branch_id in (select id from br) and i.issued_on between p_from and p_to),
    'returned', (select count(*) from public.library_issue i where i.library_branch_id in (select id from br) and i.returned_on between p_from and p_to),
    'returned_late', (select count(*) from public.library_issue i where i.library_branch_id in (select id from br) and i.returned_on between p_from and p_to and i.returned_on > i.due_on),
    'fines_charged', (select coalesce(sum(i.fine_amount), 0) from public.library_issue i where i.library_branch_id in (select id from br) and i.returned_on between p_from and p_to),
    'fines_collected', (select coalesce(sum(i.fine_amount), 0) from public.library_issue i, f where i.library_branch_id in (select id from br) and i.fine_paid and not i.fine_waived and i.fine_settled_at >= f.t0 and i.fine_settled_at < f.t1),
    'fines_waived', (select coalesce(sum(i.fine_amount), 0) from public.library_issue i, f where i.library_branch_id in (select id from br) and i.fine_waived and i.fine_settled_at >= f.t0 and i.fine_settled_at < f.t1),
    'visits', (select count(*) from public.library_visit v, f where v.branch_unit_id in (select id from br) and v.in_at >= f.t0 and v.in_at < f.t1),
    'members', (select count(distinct coalesce(i.student_id, -i.staff_id)) from public.library_issue i where i.library_branch_id in (select id from br) and i.issued_on between p_from and p_to),
    'top_titles', (select coalesce(jsonb_agg(t order by t.n desc, t.title), '[]'::jsonb) from (
        select b.title, b.accession_no, count(*) n from public.library_issue i join public.library_book b on b.id = i.book_id
         where i.library_branch_id in (select id from br) and i.issued_on between p_from and p_to group by b.title, b.accession_no order by count(*) desc limit 10) t),
    'by_category', (select coalesce(jsonb_agg(t order by t.n desc), '[]'::jsonb) from (
        select b.category, count(*) n from public.library_issue i join public.library_book b on b.id = i.book_id
         where i.library_branch_id in (select id from br) and i.issued_on between p_from and p_to group by b.category) t))
  where p_to - p_from between 0 and 400;
$$;
revoke all on function public.ops_lib_report(bigint, date, date) from public, anon;
grant execute on function public.ops_lib_report(bigint, date, date) to authenticated;

notify pgrst, 'reload schema';
commit;
