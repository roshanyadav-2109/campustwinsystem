-- 1117: research records (Digii comparison, row 123), colleges and universities only. Teachers enter their own publications,
-- patents, funded projects, consultancy, awards and the PhD scholars they guide; the Head of Department or the research cell
-- confirms; confirmed ones are what NAAC criterion 3 and NIRF count. One record per piece of work, with every colleague named on
-- it, so two authors never type the same paper. HR keeps no list of publications: this is the only place.
-- Money (project grants, consultancy) is shown only to the IQAC, the research cell and the people of that project. So projects and
-- consultancy are confirmed by the research cell or the IQAC, never by someone who may not see the amount.

create table if not exists acad.research_item (
  id bigint generated always as identity primary key,
  school_id bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  department_id bigint references public.department(id) on delete set null,
  kind text not null check (kind in ('publication', 'patent', 'project', 'consultancy', 'award', 'scholar')),
  sub text check (sub in ('journal', 'conference', 'book', 'chapter', 'full_time', 'part_time', 'government', 'other_agency')),
  title text not null check (char_length(title) between 2 and 500),
  place text check (char_length(place) <= 300),            -- journal, conference, publisher, agency, client, awarding body
  on_date date not null,                                   -- published, granted or filed, started, received, registered
  ends_on date,                                            -- project or consultancy end; the PhD award
  status text check (status in ('filed', 'published', 'granted', 'ongoing', 'completed', 'registered', 'coursework', 'research', 'submitted', 'awarded', 'left')),
  doi text check (char_length(doi) <= 200), issn text check (char_length(issn) <= 20), isbn text check (char_length(isbn) <= 20),
  indexing text[] not null default '{}' check (indexing <@ array['scopus', 'wos', 'ugc_care', 'pubmed', 'ieee', 'other']),
  number text check (char_length(number) <= 80),           -- volume and pages, patent number, sanction number, scholar's registration number
  level text check (level in ('institution', 'state', 'national', 'international')),
  amount numeric(14,2) check (amount >= 0),
  scholar_name text check (char_length(scholar_name) <= 120),
  student_id bigint references public.student(id) on delete set null,
  link text check (link ~ '^https://\S+$' and char_length(link) <= 500),
  proof_key text,
  state text not null default 'waiting' check (state in ('waiting', 'confirmed', 'returned')),
  note text check (char_length(note) <= 300),              -- why it was sent back
  entered_by bigint references public.staff(id) on delete set null,
  decided_by bigint references public.staff(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on is null or ends_on >= on_date),
  check (kind <> 'scholar' or scholar_name is not null)
);
create index if not exists research_item_school_idx on acad.research_item (school_id, kind, on_date);
create index if not exists research_item_dept_idx on acad.research_item (department_id);
create index if not exists research_item_student_idx on acad.research_item (student_id);
create index if not exists research_item_entered_idx on acad.research_item (entered_by);
create index if not exists research_item_decided_idx on acad.research_item (decided_by);
create unique index if not exists research_item_doi on acad.research_item (school_id, lower(doi)) where doi is not null;

create table if not exists acad.research_person (
  id bigint generated always as identity primary key,
  school_id bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  item_id bigint not null references acad.research_item(id) on delete cascade,
  staff_id bigint references public.staff(id) on delete cascade,
  name text check (char_length(name) between 1 and 120),   -- someone from outside
  role text not null check (role in ('author', 'inventor', 'lead', 'member', 'guide', 'co_guide', 'receiver')),
  seq smallint not null default 1,
  check ((staff_id is null) <> (name is null))
);
create index if not exists research_person_item_idx on acad.research_person (item_id);
create index if not exists research_person_staff_idx on acad.research_person (staff_id);
create index if not exists research_person_school_idx on acad.research_person (school_id);
create unique index if not exists research_person_once on acad.research_person (item_id, staff_id) where staff_id is not null;

-- the research cell: the teachers the IQAC (or the head) names
create table if not exists acad.research_cell (
  school_id bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  staff_id bigint not null references public.staff(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (school_id, staff_id)
);
create index if not exists research_cell_staff_idx on acad.research_cell (staff_id);

-- all three are read and written through the functions below only
do $$ declare t text; begin
  foreach t in array array['research_item', 'research_person', 'research_cell'] loop
    execute format('alter table acad.%I enable row level security', t);
    execute format('revoke all on acad.%I from public, anon, authenticated', t);
    execute format('grant all on acad.%I to service_role', t);
    execute format('drop policy if exists tenant_isolation on acad.%I', t);
    execute format('create policy tenant_isolation on acad.%I as restrictive for all using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('drop policy if exists device_block on acad.%I', t);
    execute format('create policy device_block on acad.%I as restrictive for all using ((select app.not_device())) with check ((select app.not_device()))', t);
  end loop;
end $$;

/* ---- who may do what ---- */
create or replace function app.research_on() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.is_higher_ed(public.current_school_id()) and app.not_device() and app.my_staff_id() is not null, false);
$$;
/* the research cell */
create or replace function app.research_desk() returns boolean language sql stable security definer set search_path = '' as $$
  select app.research_on() and exists (select 1 from acad.research_cell c join public.staff s on s.id = c.staff_id where c.staff_id = app.my_staff_id() and c.school_id = public.current_school_id() and s.left_on is null);
$$;
/* sees amounts of every record: the IQAC and the research cell; a principal sees no money even with one of these */
create or replace function app.research_money() returns boolean language sql stable security definer set search_path = '' as $$
  select app.research_on() and (app.research_desk() or app.has_access('accreditation')) and not coalesce(app.is_head(), false);
$$;
/* reads every record (without amounts, unless the line above) */
create or replace function app.research_all() returns boolean language sql stable security definer set search_path = '' as $$
  select app.research_on() and (app.research_desk() or app.does_accreditation() or app.my_access_types() && array['governing', 'deputy_head', 'registrar'] or coalesce(app.is_management(), false));
$$;
create or replace function app.research_mine(p_item bigint) returns boolean language sql stable security definer set search_path = '' as $$
  select app.research_on() and exists (select 1 from acad.research_item i where i.id = p_item and i.school_id = public.current_school_id()
    and (i.entered_by = app.my_staff_id() or exists (select 1 from acad.research_person p where p.item_id = i.id and p.staff_id = app.my_staff_id())));
$$;
/* confirms or sends back: the research cell and the IQAC everything; a Head of Department their department's, except where there is money.
   Nobody confirms a record they entered or are named on. */
create or replace function app.research_can_decide(p_item bigint) returns boolean language sql stable security definer set search_path = '' as $$
  select app.research_on() and not app.research_mine(p_item) and exists (select 1 from acad.research_item i where i.id = p_item and i.school_id = public.current_school_id()
    and (app.research_money() or (i.kind not in ('project', 'consultancy') and i.department_id in (select app.my_headed_departments()))));
$$;

/* ---- the page ---- */
create or replace function public.research_setup() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_me bigint := app.my_staff_id();
begin
  if not app.research_on() then return null; end if;
  return jsonb_build_object('me', v_me, 'all', app.research_all(), 'money', app.research_money(),
    'department', (select d from app.staff_home_departments(v_me) d order by d limit 1),
    'heads', coalesce((select jsonb_agg(d) from (select app.my_headed_departments() d union select app.my_dean_departments()) x), '[]'::jsonb),
    'can_cell', app.has_access('accreditation') or coalesce(app.is_head(), false),
    'cell', coalesce((select jsonb_agg(c.staff_id) from acad.research_cell c where c.school_id = v_school), '[]'::jsonb),
    'departments', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name) order by d.name) from public.department d where d.school_id = v_school), '[]'::jsonb),
    'staff', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name) order by s.full_name) from public.staff s
                       where s.school_id = v_school and s.left_on is null and s.role::text in ('subject_teacher', 'class_teacher', 'principal')), '[]'::jsonb));
end $$;

/* mine: the records I entered or am named on. Otherwise what my position reads: all, or my departments'. */
create or replace function public.research_list(p_mine boolean default true) returns setof jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_all boolean; v_money boolean; v_d bigint[]; v_me bigint := app.my_staff_id();
begin
  if not app.research_on() then return; end if;
  v_all := app.research_all(); v_money := app.research_money();
  v_d := array(select app.my_headed_departments() union select app.my_dean_departments());
  return query
  select (to_jsonb(i) - 'school_id' - 'proof_key' - 'amount' - 'decided_by' - 'entered_by' - 'student_id' - 'updated_at')
    || jsonb_build_object('department', d.name, 'has_proof', i.proof_key is not null, 'mine', m.mine, 'can_decide', app.research_can_decide(i.id),
        'can_change', m.mine and (i.state <> 'confirmed' or i.kind in ('project', 'consultancy', 'scholar', 'patent')),
        'money', v_money or m.mine, 'amount', case when v_money or m.mine then i.amount end,
        'entered', e.full_name, 'decided', b.full_name,
        'people', coalesce((select jsonb_agg(jsonb_build_object('staff_id', p.staff_id, 'name', coalesce(s.full_name, p.name), 'role', p.role) order by p.seq, p.id)
                            from acad.research_person p left join public.staff s on s.id = p.staff_id where p.item_id = i.id), '[]'::jsonb))
  from acad.research_item i
  cross join lateral (select i.entered_by = v_me or exists (select 1 from acad.research_person p where p.item_id = i.id and p.staff_id = v_me) mine) m
  left join public.department d on d.id = i.department_id left join public.staff e on e.id = i.entered_by left join public.staff b on b.id = i.decided_by
  where i.school_id = public.current_school_id()
    and case when p_mine then coalesce(m.mine, false) else v_all or i.department_id = any(v_d) end
  order by (i.state = 'waiting') desc, i.on_date desc, i.id desc limit 3000;
end $$;

create or replace function public.research_save(p_id bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_me bigint := app.my_staff_id(); v_id bigint; o acad.research_item; k text := p ->> 'kind'; v_title text := nullif(btrim(coalesce(p ->> 'title', '')), '');
  v_on date; v_ends date; v_doi text; v_amt numeric; v_people jsonb := coalesce(p -> 'people', '[]'); v_dept bigint := nullif(p ->> 'department_id', '')::bigint; v_dup record; v_state text; v_status text := nullif(p ->> 'status', '');
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not app.research_on() then raise exception 'Research records are for the staff of colleges and universities'; end if;
  if p_id is not null then
    select * into o from acad.research_item where id = p_id and school_id = v_school for update;
    if o.id is null or not app.research_mine(p_id) then raise exception 'Only the people named on this record can change it'; end if;
    if o.state = 'confirmed' and o.kind not in ('project', 'consultancy', 'scholar', 'patent') then raise exception 'This is confirmed. Ask the research cell or your Head of Department to send it back first'; end if;
    k := o.kind;
  end if;
  if k is null or k not in ('publication', 'patent', 'project', 'consultancy', 'award', 'scholar') then raise exception 'Choose what you are adding'; end if;
  if v_title is null or char_length(v_title) > 500 then raise exception '%', case when k = 'scholar' then 'Write the research topic' else 'Write the title' end; end if;
  begin v_on := (p ->> 'on_date')::date; v_ends := nullif(p ->> 'ends_on', '')::date; v_amt := nullif(p ->> 'amount', '')::numeric;
  exception when others then raise exception 'Check the dates and the amount'; end;
  if v_on is null then raise exception 'Give the date'; end if;
  if v_on > v_today and k not in ('project', 'consultancy') then raise exception 'That date has not come yet'; end if;
  if v_on < date '1950-01-01' then raise exception 'Check the date'; end if;
  if v_ends is not null and v_ends < v_on then raise exception 'The end is before the start'; end if;
  if v_amt < 0 or v_amt >= 1e12 then raise exception 'Check the amount'; end if;
  if k = 'publication' and coalesce(p ->> 'sub', '') not in ('journal', 'conference', 'book', 'chapter') then raise exception 'Choose journal, conference, book or chapter'; end if;
  if k = 'project' and coalesce(p ->> 'sub', '') not in ('government', 'other_agency') then raise exception 'Say whether a government agency pays for it'; end if;
  if k = 'scholar' and coalesce(p ->> 'sub', '') not in ('full_time', 'part_time') then raise exception 'Choose full time or part time'; end if;
  if k in ('publication', 'project', 'consultancy', 'award') and nullif(btrim(coalesce(p ->> 'place', '')), '') is null then
    raise exception '%', case k when 'publication' then 'Write the journal, conference or publisher' when 'project' then 'Write the agency' when 'consultancy' then 'Write the client' else 'Write who gave the award' end; end if;
  if k in ('project', 'consultancy') and v_amt is null then raise exception 'Give the amount'; end if;
  if k = 'scholar' and nullif(btrim(coalesce(p ->> 'scholar_name', '')), '') is null then raise exception 'Write the scholar''s name'; end if;
  if (k = 'patent' and coalesce(v_status, '') not in ('filed', 'published', 'granted')) or (k in ('project', 'consultancy') and coalesce(v_status, '') not in ('ongoing', 'completed'))
     or (k = 'scholar' and coalesce(v_status, '') not in ('registered', 'coursework', 'research', 'submitted', 'awarded', 'left')) then raise exception 'Choose the stage'; end if;
  if k = 'scholar' and v_status = 'awarded' and v_ends is null then raise exception 'Give the date of the award'; end if;
  -- the DOI as people paste it, kept in one form
  v_doi := nullif(regexp_replace(lower(btrim(coalesce(p ->> 'doi', ''))), '^(https?://(dx\.)?doi\.org/|doi:\s*)', ''), '');
  if v_doi is not null and v_doi !~ '^10\.\d{4,9}/\S+$' then raise exception 'A DOI looks like 10.1000/182'; end if;
  if nullif(p ->> 'link', '') is not null and (p ->> 'link') !~ '^https://\S+$' then raise exception 'The link starts with https://'; end if;
  if v_dept is null or not exists (select 1 from public.department where id = v_dept and school_id = v_school) then raise exception 'Choose the department'; end if;
  if jsonb_typeof(v_people) <> 'array' or jsonb_array_length(v_people) > 40 then raise exception 'Up to 40 people'; end if;
  if exists (select 1 from jsonb_array_elements(v_people) x where nullif(x ->> 'staff_id', '') is not null and not exists (select 1 from public.staff s where s.id = (x ->> 'staff_id')::bigint and s.school_id = v_school)) then raise exception 'That person is not at this institution'; end if;
  -- a new record is about yourself; whoever changes it later cannot drop out of it by mistake
  if not exists (select 1 from jsonb_array_elements(v_people) x where (x ->> 'staff_id') = v_me::text) then raise exception 'Your own name must be on it'; end if;
  select i.id, e.full_name into v_dup from acad.research_item i left join public.staff e on e.id = i.entered_by
   where i.school_id = v_school and i.id is distinct from p_id and ((v_doi is not null and lower(i.doi) = v_doi)
     or (i.kind = k and lower(i.title) = lower(v_title) and extract(year from i.on_date) = extract(year from v_on) and lower(coalesce(i.scholar_name, '')) = lower(coalesce(btrim(p ->> 'scholar_name'), '')))) limit 1;
  if v_dup.id is not null then raise exception 'This is already entered%. Ask them to add your name', coalesce(' by ' || v_dup.full_name, ''); end if;
  if p_id is null then
    insert into acad.research_item (school_id, kind, title, on_date, scholar_name, entered_by) values (v_school, k, v_title, v_on, case when k = 'scholar' then left(btrim(p ->> 'scholar_name'), 120) end, v_me) returning id into v_id;
  else v_id := p_id; end if;
  -- a confirmed project, scholar or patent goes back for a look whenever it changes: the report must not count an unchecked change
  v_state := 'waiting';
  update acad.research_item set department_id = v_dept, title = v_title, on_date = v_on, ends_on = v_ends, status = v_status,
      sub = case when k in ('publication', 'project', 'scholar') then p ->> 'sub' end, place = nullif(btrim(left(coalesce(p ->> 'place', ''), 300)), ''),
      doi = case when k = 'publication' then v_doi end, issn = case when k = 'publication' then nullif(btrim(left(coalesce(p ->> 'issn', ''), 20)), '') end, isbn = case when k = 'publication' then nullif(btrim(left(coalesce(p ->> 'isbn', ''), 20)), '') end,
      indexing = case when k = 'publication' then array(select x from jsonb_array_elements_text(case when jsonb_typeof(p -> 'indexing') = 'array' then p -> 'indexing' else '[]' end) x where x in ('scopus', 'wos', 'ugc_care', 'pubmed', 'ieee', 'other')) else '{}' end,
      number = nullif(btrim(left(coalesce(p ->> 'number', ''), 80)), ''), level = case when k = 'award' and p ->> 'level' in ('institution', 'state', 'national', 'international') then p ->> 'level' end,
      amount = case when k in ('project', 'consultancy') then v_amt end, scholar_name = case when k = 'scholar' then left(btrim(p ->> 'scholar_name'), 120) end,
      link = nullif(left(btrim(coalesce(p ->> 'link', '')), 500), ''), state = v_state, note = null, decided_by = null, decided_at = null, updated_at = now()
   where id = v_id;
  delete from acad.research_person where item_id = v_id;
  insert into acad.research_person (school_id, item_id, staff_id, name, role, seq)
  select v_school, v_id, x.sid, case when x.sid is null then x.name end, x.role, x.n from (
    select distinct on (coalesce(nullif(e ->> 'staff_id', ''), lower(btrim(e ->> 'name')))) nullif(e ->> 'staff_id', '')::bigint sid, left(btrim(e ->> 'name'), 120) name, n::smallint n,
      case k when 'publication' then 'author' when 'patent' then 'inventor' when 'award' then 'receiver'
             when 'scholar' then case when e ->> 'role' = 'co_guide' then 'co_guide' else 'guide' end else case when e ->> 'role' = 'lead' then 'lead' else 'member' end end role
    from jsonb_array_elements(v_people) with ordinality y(e, n) where nullif(e ->> 'staff_id', '') is not null or nullif(btrim(coalesce(e ->> 'name', '')), '') is not null
    order by coalesce(nullif(e ->> 'staff_id', ''), lower(btrim(e ->> 'name'))), n) x;
  perform app.grad_audit(v_school, case when p_id is null then 'added' else 'changed' end, 'Research record', v_id, v_title, array[k]);
  return v_id;
end $$;

create or replace function public.research_decide(p_ids bigint[], p_confirm boolean, p_note text default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; n int := 0; v_note text := nullif(btrim(coalesce(p_note, '')), ''); r acad.research_item;
begin
  if p_confirm is null then raise exception 'Confirm it or send it back'; end if;
  if coalesce(cardinality(p_ids), 0) = 0 or cardinality(p_ids) > 200 then raise exception 'Choose up to 200 records'; end if;
  if not p_confirm and v_note is null then raise exception 'Write what needs changing'; end if;
  if char_length(v_note) > 300 then raise exception 'Keep the reason under 300 letters'; end if;
  foreach v_id in array p_ids loop
    if not app.research_can_decide(v_id) then
      raise exception '%', case when app.research_mine(v_id) then 'Someone else must confirm this: your name is on it'
        when exists (select 1 from acad.research_item i where i.id = v_id and i.school_id = public.current_school_id() and i.kind in ('project', 'consultancy')) then 'Projects and consultancy are confirmed by the research cell or the IQAC'
        else 'You cannot confirm this record' end;
    end if;
    update acad.research_item set state = case when p_confirm then 'confirmed' else 'returned' end, note = case when p_confirm then null else v_note end, decided_by = app.my_staff_id(), decided_at = now()
     where id = v_id and state <> case when p_confirm then 'confirmed' else 'returned' end returning * into r;
    if found then n := n + 1; perform app.grad_audit(r.school_id, 'changed', 'Research record', r.id, r.title, array[case when p_confirm then 'confirmed' else 'sent back' end]); end if;
  end loop;
  return n;
end $$;

create or replace function public.research_remove(p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
declare r acad.research_item;
begin
  select * into r from acad.research_item where id = p_id and school_id = public.current_school_id();
  if r.id is null or not app.research_on() or r.entered_by is distinct from app.my_staff_id() then raise exception 'Only the person who entered it can remove it'; end if;
  if r.state = 'confirmed' then raise exception 'This is confirmed and counted. Ask for it to be sent back first'; end if;
  delete from acad.research_item where id = p_id;
  perform app.grad_audit(r.school_id, 'removed', 'Research record', r.id, r.title, array[r.kind]);
end $$;

/* the proof (first page, certificate, sanction letter): uploaded by its people, opened by them and by whoever reads the record.
   A project's papers carry the amount, so they open only for those who may see it. */
create or replace function public.research_upload_ok(p_id bigint) returns bigint language sql stable security definer set search_path = '' as $$
  select i.school_id from acad.research_item i where i.id = p_id and i.school_id = public.current_school_id() and app.research_mine(i.id) and (i.state <> 'confirmed' or i.proof_key is null);
$$;
create or replace function public.research_set_proof(p_id bigint, p_key text) returns void language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.research_upload_ok(p_id); v_dir text;
begin
  if v_school is null then raise exception 'Only the people named on this record can add its proof'; end if;
  v_dir := public.tenant_prefix(v_school) || '/research/item-' || p_id || '/';
  if left(coalesce(p_key, ''), length(v_dir)) <> v_dir or substr(p_key, length(v_dir) + 1) !~ '^[0-9a-f-]{36}\.(pdf|jpg|png)$' then raise exception 'Upload the file first'; end if;
  update acad.research_item set proof_key = p_key, updated_at = now() where id = p_id;
end $$;
create or replace function public.research_proof_key(p_id bigint) returns text language sql stable security definer set search_path = '' as $$
  select i.proof_key from acad.research_item i where i.id = p_id and i.school_id = public.current_school_id() and app.research_on()
    and (app.research_mine(i.id) or app.research_money()
         or (i.kind not in ('project', 'consultancy') and (app.research_all() or i.department_id in (select app.my_headed_departments() union select app.my_dean_departments()))));
$$;

create or replace function public.research_cell_set(p_staff bigint, p_on boolean) returns void language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_name text;
begin
  if not app.research_on() or not (app.has_access('accreditation') or coalesce(app.is_head(), false)) then raise exception 'The IQAC or the head names the research cell'; end if;
  select full_name into v_name from public.staff where id = p_staff and school_id = v_school and left_on is null;
  if v_name is null then raise exception 'That person is not at this institution'; end if;
  if p_on then insert into acad.research_cell (school_id, staff_id) values (v_school, p_staff) on conflict do nothing;
  else delete from acad.research_cell where school_id = v_school and staff_id = p_staff; end if;
  perform app.grad_audit(v_school, case when p_on then 'added' else 'removed' end, 'Research cell', p_staff, v_name);
end $$;

/* confirmed records counted by year, kind and department: calendar years, or the institution's academic years ("2025-26").
   For the IQAC and the research cell with the amounts; for the others who read reports without. */
create or replace function public.research_counts(p_academic boolean default false) returns table (year text, kind text, sub text, department text, records int, indexed int, amount numeric)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_m int; v_all boolean; v_money boolean; v_d bigint[];
begin
  if not app.research_on() then return; end if;
  v_all := app.research_all() or app.reads_accreditation(); v_money := app.research_money();
  v_d := array(select app.my_headed_departments() union select app.my_dean_departments());
  v_m := case when p_academic then coalesce((select extract(month from y.start_date)::int from public.academic_year y where y.id = app.current_year_id()), 7) else 1 end;
  return query
  select case when p_academic then x.y || '-' || lpad(((x.y + 1) % 100)::text, 2, '0') else x.y::text end, x.kind, x.s, d.name, count(*)::int,
    count(*) filter (where x.indexing && array['scopus', 'wos', 'ugc_care'])::int, case when v_money then sum(x.amount) end
  from (select i.kind, case when i.kind in ('patent', 'scholar') then i.status else i.sub end s, i.department_id, i.indexing, i.amount,
          extract(year from q.dt - make_interval(months => v_m - 1))::int y
        from acad.research_item i cross join lateral (select case when i.kind = 'scholar' and i.status = 'awarded' then i.ends_on else i.on_date end dt) q
        where i.school_id = v_school and i.state = 'confirmed') x
  left join public.department d on d.id = x.department_id
  where v_all or x.department_id = any(v_d)
  group by x.y, x.kind, x.s, d.name order by x.y desc, x.kind, x.s, d.name;
end $$;

revoke all on function app.research_on(), app.research_desk(), app.research_money(), app.research_all(), app.research_mine(bigint), app.research_can_decide(bigint) from public, anon;
revoke all on function public.research_setup(), public.research_list(boolean), public.research_save(bigint, jsonb), public.research_decide(bigint[], boolean, text), public.research_remove(bigint),
  public.research_upload_ok(bigint), public.research_set_proof(bigint, text), public.research_proof_key(bigint), public.research_cell_set(bigint, boolean), public.research_counts(boolean) from public, anon;
grant execute on function public.research_setup(), public.research_list(boolean), public.research_save(bigint, jsonb), public.research_decide(bigint[], boolean, text), public.research_remove(bigint),
  public.research_upload_ok(bigint), public.research_set_proof(bigint, text), public.research_proof_key(bigint), public.research_cell_set(bigint, boolean), public.research_counts(boolean) to authenticated;
notify pgrst, 'reload schema';
