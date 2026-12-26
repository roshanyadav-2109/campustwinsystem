-- 1082: final degree and diploma certificates (Digii comparison, row 53). After a convocation is held and its students are
-- graduated, the Registrar's office, the head or the Controller of Examinations issues one numbered certificate for each
-- graduate, with a check code anyone can scan. A second print is a duplicate, with a reason. A graduation that is undone or a
-- degree that is revoked makes the certificate invalid by itself. Where an affiliating university runs the exams, it awards
-- the degree, not the college.

create table if not exists acad.degree_certificate (
  id bigint generated always as identity primary key,
  school_id bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  entry_id bigint references acad.convocation_entry(id) on delete set null,
  kind text not null check (kind in ('degree', 'diploma', 'certificate')),
  number text not null,
  verify_token text not null unique default encode(extensions.gen_random_bytes(18), 'hex'),
  snapshot jsonb not null,
  issued_at timestamptz not null default now(),
  issued_by bigint references public.staff(id) on delete set null,
  unique (school_id, number)
);
create unique index if not exists degree_certificate_entry_key on acad.degree_certificate (entry_id) where entry_id is not null;
create index if not exists degree_certificate_student_idx on acad.degree_certificate (student_id);

create table if not exists acad.degree_duplicate (
  id bigint generated always as identity primary key,
  school_id bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  certificate_id bigint not null references acad.degree_certificate(id) on delete cascade,
  copy_no int not null,
  reason text not null check (char_length(reason) between 3 and 300),
  issued_at timestamptz not null default now(),
  issued_by bigint references public.staff(id) on delete set null,
  unique (certificate_id, copy_no)
);
create index if not exists degree_duplicate_school_idx on acad.degree_duplicate (school_id);

alter table acad.degree_certificate enable row level security;
alter table acad.degree_duplicate enable row level security;
revoke all on acad.degree_certificate, acad.degree_duplicate from public, anon, authenticated;
grant select on acad.degree_certificate, acad.degree_duplicate to authenticated;
grant all on acad.degree_certificate, acad.degree_duplicate to service_role;
create policy tenant_isolation on acad.degree_certificate as restrictive for all using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
create policy device_block on acad.degree_certificate as restrictive for all using ((select app.not_device())) with check ((select app.not_device()));
create policy dc_read on acad.degree_certificate for select using ((select app.grad_reader()) or app.owns_student(student_id));
create policy tenant_isolation on acad.degree_duplicate as restrictive for all using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
create policy device_block on acad.degree_duplicate as restrictive for all using ((select app.not_device())) with check ((select app.not_device()));
create policy dd_read on acad.degree_duplicate for select using ((select app.grad_reader()));

/* everyone graduated at this convocation who has no certificate yet; safe to press twice */
create or replace function public.issue_degree_certificates(p_conv bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); c acad.convocation; v_year text; v_from int; n int := 0; v_uni int;
begin
  if not coalesce(app.not_device(), false) or not coalesce(app.grad_admin(), false) then raise exception 'Only the Registrar, the Controller of Examinations or the head issue degree certificates'; end if;
  select * into c from acad.convocation where id = p_conv and school_id = v_school for update;
  if c.id is null then raise exception 'Unknown convocation'; end if;
  if c.status <> 'done' then raise exception 'Mark the students graduated first'; end if;
  select count(*) into v_uni from acad.convocation_entry e where e.convocation_id = c.id and e.graduated_at is not null and coalesce(app.university_runs_exams(v_school, e.programme_id), false);
  perform pg_advisory_xact_lock(hashtext('degree-serial'), v_school::int);
  v_year := to_char(c.held_on, 'YYYY');
  select coalesce(max(substring(d.number from '[0-9]+$')::int), 0) into v_from from acad.degree_certificate d where d.school_id = v_school and d.number like 'DC-' || v_year || '-%';
  with todo as (
    select e.*, s.full_name, s.admission_no, s.university_reg_no, p.name as programme,
           row_number() over (order by e.seat_no nulls last, s.full_name, e.id) as rn
      from acad.convocation_entry e join public.student s on s.id = e.student_id left join public.programme p on p.id = e.programme_id
     where e.convocation_id = c.id and e.graduated_at is not null and e.revoked_at is null
       and not coalesce(app.university_runs_exams(v_school, e.programme_id), false)
       and not exists (select 1 from acad.degree_certificate d where d.entry_id = e.id))
  insert into acad.degree_certificate (school_id, student_id, entry_id, kind, number, snapshot, issued_by)
  select v_school, t.student_id, t.id, case when t.degree_title ~* 'diploma' then 'diploma' when t.degree_title ~* '\mcertificate\M' then 'certificate' else 'degree' end,
         'DC-' || v_year || '-' || lpad((v_from + t.rn)::text, 5, '0'),
         jsonb_build_object('name', t.full_name, 'admission_no', t.admission_no, 'reg_no', t.university_reg_no, 'programme', t.programme, 'title', t.degree_title,
           'division', t.division, 'cgpa', t.cgpa, 'medal', t.medal, 'held_on', c.held_on, 'convocation', c.title), app.my_staff_id()
    from todo t;
  get diagnostics n = row_count;
  if n > 0 then perform app.grad_audit(v_school, 'added', 'Degree certificates', c.id, c.title || ': ' || n || ' issued', array['number']); end if;
  return jsonb_build_object('issued', n, 'by_university', v_uni);
end $$;

create or replace function public.degree_certificates(p_conv bigint)
returns table (id bigint, entry_id bigint, student_id bigint, kind text, number text, verify_token text, snapshot jsonb, issued_on date, copies int)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(app.not_device(), false) or not coalesce(app.grad_reader(), false) then raise exception 'Only the Registrar, the exam cell or the head see degree certificates'; end if;
  return query select d.id, d.entry_id, d.student_id, d.kind, d.number, d.verify_token, d.snapshot, (d.issued_at at time zone 'Asia/Kolkata')::date,
      (select count(*)::int from acad.degree_duplicate x where x.certificate_id = d.id)
    from acad.degree_certificate d join acad.convocation_entry e on e.id = d.entry_id
   where e.convocation_id = p_conv and d.school_id = public.current_school_id() and e.revoked_at is null order by d.number;
end $$;

/* a lost or damaged certificate: the same number, marked duplicate, with the reason on record */
create or replace function public.degree_duplicate(p_id bigint, p_reason text) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); d acad.degree_certificate; v_n int; v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not coalesce(app.not_device(), false) or not coalesce(app.grad_admin(), false) then raise exception 'Only the Registrar, the Controller of Examinations or the head issue a duplicate'; end if;
  select * into d from acad.degree_certificate where id = p_id and school_id = v_school for update;
  if d.id is null or not exists (select 1 from acad.convocation_entry e where e.id = d.entry_id and e.revoked_at is null) then raise exception 'This certificate is not valid any more'; end if;
  if char_length(v_reason) not between 3 and 300 then raise exception 'Give the reason'; end if;
  select coalesce(max(x.copy_no), 0) + 1 into v_n from acad.degree_duplicate x where x.certificate_id = d.id;
  insert into acad.degree_duplicate (school_id, certificate_id, copy_no, reason, issued_by) values (v_school, d.id, v_n, v_reason, app.my_staff_id());
  perform app.grad_audit(v_school, 'added', 'Duplicate degree certificate', d.id, d.number || ': duplicate ' || v_n || ': ' || v_reason, array['copy']);
  return v_n;
end $$;

/* the public check from the printed code */
create or replace function public.verify_degree(p_token text)
returns table (valid boolean, number text, student_name text, title text, division text, held_on date, school_name text)
language sql stable security definer set search_path = '' as $$
  select coalesce((select e.revoked_at is null and e.graduated_at is not null from acad.convocation_entry e where e.id = d.entry_id), false),
    d.number, d.snapshot ->> 'name', d.snapshot ->> 'title', d.snapshot ->> 'division', (d.snapshot ->> 'held_on')::date, sc.name
  from acad.degree_certificate d join public.school sc on sc.id = d.school_id
  where d.verify_token = p_token and length(p_token) between 20 and 64;
$$;

revoke all on function public.issue_degree_certificates(bigint), public.degree_certificates(bigint), public.degree_duplicate(bigint, text) from public, anon;
grant execute on function public.issue_degree_certificates(bigint), public.degree_certificates(bigint), public.degree_duplicate(bigint, text) to authenticated;
revoke all on function public.verify_degree(text) from public;
grant execute on function public.verify_degree(text) to anon, authenticated;

