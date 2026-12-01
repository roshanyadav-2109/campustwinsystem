-- =============================================================================
-- 0484: student e-portfolio (schools, colleges and universities).
--   * sections: projects, certificates, achievements, activities and clubs, internships,
--     publications, skills; each item with dates, a description, a web link and/or one
--     private file (the existing private uploads: <tenant>/students/<id>/portfolio/...).
--   * only the student writes their portfolio. Visibility per item:
--       private      the student (and, in schools, their parents) only
--       institution  also staff who see the student (class teacher, office, exam cell, HoD...)
--       shared       also anyone holding one of the student's share links (until it expires)
--     Other students never see anyone's portfolio.
--   * staff who see the student mark an item "verified by the institution" (with a note);
--     the student editing the item or its file removes the verification.
--   * share links: random token, 1 to 90 days, can be withdrawn; read without signing in
--     through portfolio_by_token (expiry checked in the database).
--   * parents of school students read their child's portfolio (all items), never write.
-- =============================================================================
begin;

create table if not exists public.portfolio_item (
  id           bigint generated always as identity primary key,
  school_id    bigint not null references public.school(id) on delete cascade,
  student_id   bigint not null references public.student(id) on delete cascade,
  section      text not null check (section in ('project', 'certificate', 'achievement', 'activity', 'internship', 'publication', 'skill')),
  title        text not null check (char_length(title) between 1 and 160),
  organisation text check (organisation is null or char_length(organisation) <= 160),
  started_on   date,
  ended_on     date,
  description  text check (description is null or char_length(description) <= 2000),
  link_url     text check (link_url is null or (char_length(link_url) <= 500 and link_url ~ '^https?://[^\s]+$')),
  file_key     text check (file_key is null or char_length(file_key) <= 400),
  file_name    text check (file_name is null or char_length(file_name) <= 200),
  visibility   text not null default 'institution' check (visibility in ('private', 'institution', 'shared')),
  verified_by  bigint references public.staff(id) on delete set null,
  verified_at  timestamptz,
  verify_note  text check (verify_note is null or char_length(verify_note) <= 300),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (ended_on is null or started_on is null or ended_on >= started_on)
);
create index if not exists idx_portfolio_item_student on public.portfolio_item (student_id, section);
create table if not exists public.portfolio_share (
  id          bigint generated always as identity primary key,
  school_id   bigint not null references public.school(id) on delete cascade,
  student_id  bigint not null references public.student(id) on delete cascade,
  token       text not null unique default encode(extensions.gen_random_bytes(24), 'hex'),
  label       text check (label is null or char_length(label) <= 80),
  expires_at  timestamptz not null,
  revoked_at  timestamptz,
  views       int not null default 0,
  last_viewed_at timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists idx_portfolio_share_student on public.portfolio_share (student_id);

do $$ declare t text; begin
  foreach t in array array['portfolio_item', 'portfolio_share'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on public.%I', t);
    execute format('create policy tenant_isolation on public.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete, truncate, trigger, references on public.%I from authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- ---- who ---------------------------------------------------------------------------------
-- the signed-in person IS this student (not a parent)
create or replace function app.is_me_student(p_student bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.current_membership() m where m.role = 'student' and m.student_id = p_student);
$$;
-- reads the whole portfolio: the student, or a parent at a school
create or replace function app.portfolio_owner_reads(p_student bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_me_student(p_student)
      or (app.owns_student(p_student) and not public.is_higher_ed((select s.school_id from public.student s where s.id = p_student)));
$$;
-- staff who see this student (not students, not parents)
create or replace function app.portfolio_staff_reads(p_student bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.my_staff_id() is not null and (public.staff_sees_student(p_student) or coalesce(app.is_head(), false) or coalesce(app.is_management(), false));
$$;
revoke all on function app.is_me_student(bigint), app.portfolio_owner_reads(bigint), app.portfolio_staff_reads(bigint) from public, anon;
grant execute on function app.is_me_student(bigint), app.portfolio_owner_reads(bigint), app.portfolio_staff_reads(bigint) to authenticated;

drop policy if exists pi_read on public.portfolio_item;
create policy pi_read on public.portfolio_item for select to authenticated
  using (app.portfolio_owner_reads(student_id) or (visibility <> 'private' and app.portfolio_staff_reads(student_id)));
drop policy if exists ps_read on public.portfolio_share;
create policy ps_read on public.portfolio_share for select to authenticated using (app.is_me_student(student_id));

do $$ declare t record; begin
  for t in select * from (values ('portfolio_item', 'Portfolio item'), ('portfolio_share', 'Portfolio share link')) x(tbl, words) loop
    execute format('drop trigger if exists trg_log_change on public.%I', t.tbl);
    execute format('create trigger trg_log_change after insert or update or delete on public.%I for each row execute function public.log_change(%L)', t.tbl, t.words);
  end loop;
end $$;

-- ---- files -----------------------------------------------------------------------------------
-- may this person upload a file for this student's portfolio? (returns the institution)
create or replace function public.portfolio_upload_ok(p_student bigint) returns bigint
language sql stable security definer set search_path = '' as $$
  select s.school_id from public.student s where s.id = p_student and s.school_id = public.current_school_id() and app.is_me_student(p_student);
$$;
revoke all on function public.portfolio_upload_ok(bigint) from public, anon;
grant execute on function public.portfolio_upload_ok(bigint) to authenticated;

-- the file of an item the caller may read
create or replace function public.portfolio_file_key(p_item bigint) returns text
language sql stable security definer set search_path = '' as $$
  select i.file_key from public.portfolio_item i
  where i.id = p_item and i.school_id = public.current_school_id() and i.file_key is not null
    and i.file_key like public.tenant_prefix(i.school_id) || '/students/' || i.student_id || '/portfolio/%'
    and (app.portfolio_owner_reads(i.student_id) or (i.visibility <> 'private' and app.portfolio_staff_reads(i.student_id)));
$$;
revoke all on function public.portfolio_file_key(bigint) from public, anon;
grant execute on function public.portfolio_file_key(bigint) to authenticated;

-- ---- writes (the student only) --------------------------------------------------------------
create or replace function public.save_portfolio_item(p_id bigint, p_student bigint, p_section text, p_title text, p_organisation text,
  p_started_on date, p_ended_on date, p_description text, p_link_url text, p_file_key text, p_file_name text, p_visibility text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint; o public.portfolio_item; v_id bigint; v_file text := nullif(trim(coalesce(p_file_key, '')), ''); v_link text := nullif(trim(coalesce(p_link_url, '')), '');
begin
  select school_id into v_school from public.student where id = p_student and school_id = public.current_school_id();
  if v_school is null or not app.is_me_student(p_student) then raise exception 'Only the student adds to their own portfolio'; end if;
  if v_file is not null and v_file not like public.tenant_prefix(v_school) || '/students/' || p_student || '/portfolio/%' then raise exception 'Upload the file again'; end if;
  if v_link is not null and v_link !~ '^https?://[^\s]+$' then raise exception 'Give the full web address, starting with https://'; end if;
  if nullif(trim(coalesce(p_title, '')), '') is null then raise exception 'Give it a title'; end if;
  if p_id is null then
    if (select count(*) from public.portfolio_item where student_id = p_student) >= 300 then raise exception 'A portfolio holds up to 300 items'; end if;
    insert into public.portfolio_item (school_id, student_id, section, title, organisation, started_on, ended_on, description, link_url, file_key, file_name, visibility)
    values (v_school, p_student, p_section, trim(p_title), nullif(trim(coalesce(p_organisation, '')), ''), p_started_on, p_ended_on,
            nullif(trim(coalesce(p_description, '')), ''), v_link, v_file, case when v_file is null then null else left(nullif(trim(coalesce(p_file_name, '')), ''), 200) end,
            coalesce(p_visibility, 'institution'))
    returning id into v_id;
    return v_id;
  end if;
  select * into o from public.portfolio_item where id = p_id and student_id = p_student;
  if o.id is null then raise exception 'Unknown item'; end if;
  update public.portfolio_item set section = p_section, title = trim(p_title), organisation = nullif(trim(coalesce(p_organisation, '')), ''),
    started_on = p_started_on, ended_on = p_ended_on, description = nullif(trim(coalesce(p_description, '')), ''), link_url = v_link,
    file_key = v_file, file_name = case when v_file is null then null when v_file is distinct from o.file_key then left(nullif(trim(coalesce(p_file_name, '')), ''), 200) else o.file_name end,
    visibility = coalesce(p_visibility, o.visibility), updated_at = now()
  where id = p_id;
  -- what was verified has changed: the verification goes
  update public.portfolio_item i set verified_by = null, verified_at = null, verify_note = null
  where i.id = p_id and i.verified_at is not null
    and (i.section, i.title, i.organisation, i.started_on, i.ended_on, i.description, i.link_url, i.file_key)
        is distinct from (o.section, o.title, o.organisation, o.started_on, o.ended_on, o.description, o.link_url, o.file_key);
  return p_id;
end $$;
revoke all on function public.save_portfolio_item(bigint, bigint, text, text, text, date, date, text, text, text, text, text) from public, anon;
grant execute on function public.save_portfolio_item(bigint, bigint, text, text, text, date, date, text, text, text, text, text) to authenticated;

-- returns the removed file's key so the app can delete it from storage
create or replace function public.delete_portfolio_item(p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare o public.portfolio_item;
begin
  select * into o from public.portfolio_item where id = p_id and school_id = public.current_school_id();
  if o.id is null or not app.is_me_student(o.student_id) then raise exception 'Only the student removes items from their portfolio'; end if;
  delete from public.portfolio_item where id = p_id;
  return o.file_key;
end $$;
revoke all on function public.delete_portfolio_item(bigint) from public, anon;
grant execute on function public.delete_portfolio_item(bigint) to authenticated;

create or replace function public.set_portfolio_visibility(p_ids bigint[], p_visibility text) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if p_visibility not in ('private', 'institution', 'shared') then raise exception 'Choose private, institution or shared'; end if;
  if exists (select 1 from public.portfolio_item i where i.id = any(p_ids) and not app.is_me_student(i.student_id))
     or exists (select 1 from unnest(p_ids) x where not exists (select 1 from public.portfolio_item i where i.id = x and i.school_id = public.current_school_id())) then
    raise exception 'Only the student changes who sees their portfolio';
  end if;
  update public.portfolio_item set visibility = p_visibility, updated_at = now() where id = any(p_ids) and school_id = public.current_school_id();
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.set_portfolio_visibility(bigint[], text) from public, anon;
grant execute on function public.set_portfolio_visibility(bigint[], text) to authenticated;

-- ---- verification (staff who see the student; never the student or a parent) ----------------
create or replace function public.verify_portfolio_item(p_id bigint, p_verified boolean, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.portfolio_item; v_staff bigint := app.my_staff_id();
begin
  select * into o from public.portfolio_item where id = p_id and school_id = public.current_school_id();
  if o.id is null or o.visibility = 'private' then raise exception 'Unknown item'; end if;
  if v_staff is null or not app.portfolio_staff_reads(o.student_id) or coalesce(app.is_management(), false) then
    raise exception 'Only the institution''s staff who teach or look after this student verify items';
  end if;
  if app.is_me_student(o.student_id) then raise exception 'Students cannot verify their own items'; end if;
  update public.portfolio_item set verified_by = case when p_verified then v_staff end, verified_at = case when p_verified then now() end,
         verify_note = case when p_verified then left(nullif(trim(coalesce(p_note, '')), ''), 300) end
  where id = p_id;
end $$;
revoke all on function public.verify_portfolio_item(bigint, boolean, text) from public, anon;
grant execute on function public.verify_portfolio_item(bigint, boolean, text) to authenticated;

-- items waiting for verification, for staff (newest first)
create or replace function public.portfolio_to_verify(p_limit int default 200)
returns table (id bigint, student_id bigint, full_name text, admission_no text, section text, title text, organisation text,
               started_on date, ended_on date, description text, link_url text, has_file boolean, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select i.id, s.id, s.full_name, s.admission_no, i.section, i.title, i.organisation, i.started_on, i.ended_on, i.description, i.link_url, i.file_key is not null, i.updated_at
  from public.portfolio_item i join public.student s on s.id = i.student_id
  where i.school_id = public.current_school_id() and i.visibility <> 'private' and i.verified_at is null
    and app.my_staff_id() is not null and app.portfolio_staff_reads(i.student_id)
  order by i.updated_at desc limit least(greatest(coalesce(p_limit, 200), 1), 500);
$$;
revoke all on function public.portfolio_to_verify(int) from public, anon;
grant execute on function public.portfolio_to_verify(int) to authenticated;

-- ---- share links --------------------------------------------------------------------------------
create or replace function public.create_portfolio_share(p_student bigint, p_days int, p_label text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare v_school bigint; v_token text;
begin
  select school_id into v_school from public.student where id = p_student and school_id = public.current_school_id();
  if v_school is null or not app.is_me_student(p_student) then raise exception 'Only the student shares their portfolio'; end if;
  if p_days is null or p_days < 1 or p_days > 90 then raise exception 'A link lasts 1 to 90 days'; end if;
  if (select count(*) from public.portfolio_share where student_id = p_student and revoked_at is null and expires_at > now()) >= 10 then
    raise exception 'You have 10 live links; withdraw one first';
  end if;
  insert into public.portfolio_share (school_id, student_id, label, expires_at)
  values (v_school, p_student, left(nullif(trim(coalesce(p_label, '')), ''), 80), now() + make_interval(days => p_days))
  returning token into v_token;
  return v_token;
end $$;
revoke all on function public.create_portfolio_share(bigint, int, text) from public, anon;
grant execute on function public.create_portfolio_share(bigint, int, text) to authenticated;

create or replace function public.revoke_portfolio_share(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.portfolio_share set revoked_at = now()
  where id = p_id and school_id = public.current_school_id() and app.is_me_student(student_id) and revoked_at is null;
  if not found then raise exception 'Unknown link'; end if;
end $$;
revoke all on function public.revoke_portfolio_share(bigint) from public, anon;
grant execute on function public.revoke_portfolio_share(bigint) to authenticated;

-- the shared view (no sign-in): only "shared" items, only while the link is live
create or replace function public.portfolio_by_token(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare sh public.portfolio_share; v jsonb;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{48}$' then return null; end if;
  select * into sh from public.portfolio_share where token = p_token;
  if sh.id is null or sh.revoked_at is not null or sh.expires_at <= now() then return null; end if;
  update public.portfolio_share set views = views + 1, last_viewed_at = now() where id = sh.id;
  select jsonb_build_object(
    'student_name', s.full_name, 'school_name', sc.name, 'school_place', sc.place, 'expires_at', sh.expires_at,
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'section', i.section, 'title', i.title, 'organisation', i.organisation,
                         'started_on', i.started_on, 'ended_on', i.ended_on, 'description', i.description, 'link_url', i.link_url,
                         'has_file', i.file_key is not null, 'file_name', i.file_name, 'verified', i.verified_at is not null,
                         'verified_on', (i.verified_at at time zone 'Asia/Kolkata')::date)
                       order by i.section, i.ended_on desc nulls first, i.started_on desc nulls last, i.id)
                       from public.portfolio_item i where i.student_id = s.id and i.visibility = 'shared'), '[]'::jsonb))
  into v from public.student s join public.school sc on sc.id = s.school_id where s.id = sh.student_id;
  return v;
end $$;
revoke all on function public.portfolio_by_token(text) from public;
grant execute on function public.portfolio_by_token(text) to anon, authenticated;

create or replace function public.portfolio_shared_file_key(p_token text, p_item bigint) returns text
language sql stable security definer set search_path = '' as $$
  select i.file_key from public.portfolio_share sh join public.portfolio_item i on i.student_id = sh.student_id
  where p_token ~ '^[a-f0-9]{48}$' and sh.token = p_token and sh.revoked_at is null and sh.expires_at > now()
    and i.id = p_item and i.visibility = 'shared' and i.file_key is not null
    and i.file_key like public.tenant_prefix(i.school_id) || '/students/' || i.student_id || '/portfolio/%';
$$;
revoke all on function public.portfolio_shared_file_key(text, bigint) from public;
grant execute on function public.portfolio_shared_file_key(text, bigint) to anon, authenticated;
commit;
notify pgrst, 'reload schema';
