-- 1110: no-dues clearance at any time (Digii comparison, row 42; build-later 20). Colleges and universities.
-- A student who is leaving, transferring or taking a certificate asks in CampusTwin. The same departments as before graduation
-- (0481, 0945) and the same automatic dues are used, and each department marks it where it already works (CampusTwin,
-- Operations, Finance, Placement). When every department is clear, one numbered certificate is made with a check code anyone
-- can scan. The Registrar, the Controller of Examinations or the head can cancel one made in error.
-- Only adds: requests have their own tables, the batch clearance is not touched. The six functions the products share keep
-- every line they had and look at the requests as well; a request's row is numbered below zero there.

create table if not exists acad.no_dues_request (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  purpose text not null check (purpose in ('leaving', 'transfer', 'certificate')),
  note text check (note is null or char_length(note) <= 300),
  status text not null default 'open' check (status in ('open', 'closed')),
  opened_at timestamptz not null default now(),
  refreshed_at timestamptz,
  withdrawn_at timestamptz
);
create unique index if not exists no_dues_request_one_open on acad.no_dues_request (student_id) where status = 'open';
create index if not exists no_dues_request_student_idx on acad.no_dues_request (student_id);
create index if not exists no_dues_request_school_idx on acad.no_dues_request (school_id, status);
create table if not exists acad.no_dues_item (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  request_id bigint not null references acad.no_dues_request(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  dept_id bigint not null references acad.clearance_dept(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'clear', 'due')),
  amount numeric(12,2) check (amount is null or amount >= 0),
  note text check (note is null or char_length(note) <= 300),
  auto_amount numeric(12,2),
  auto_note text,
  decided_by bigint references public.staff(id) on delete set null,
  decided_user uuid,
  decided_in text check (decided_in is null or decided_in in ('campustwin', 'ops', 'finance', 'placement')),
  decided_at timestamptz,
  unique (request_id, dept_id)
);
create index if not exists no_dues_item_dept_idx on acad.no_dues_item (dept_id);
create index if not exists no_dues_item_school_idx on acad.no_dues_item (school_id);
create index if not exists no_dues_item_student_idx on acad.no_dues_item (student_id);
create table if not exists acad.no_dues_certificate (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  request_id bigint not null unique references acad.no_dues_request(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  number text not null,
  verify_token text not null unique default encode(extensions.gen_random_bytes(18), 'hex'),
  snapshot jsonb not null,
  issued_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by bigint references public.staff(id) on delete set null,
  cancel_reason text check (cancel_reason is null or char_length(cancel_reason) between 3 and 300),
  unique (school_id, number)
);
create index if not exists no_dues_certificate_student_idx on acad.no_dues_certificate (student_id);
-- requests and their rows are read and written only through the functions below
alter table acad.no_dues_request enable row level security;
alter table acad.no_dues_item enable row level security;
revoke all on acad.no_dues_request, acad.no_dues_item from public, anon, authenticated;
grant all on acad.no_dues_request, acad.no_dues_item to service_role;
drop policy if exists tenant_isolation on acad.no_dues_request;
create policy tenant_isolation on acad.no_dues_request as restrictive for all using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists tenant_isolation on acad.no_dues_item;
create policy tenant_isolation on acad.no_dues_item as restrictive for all using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
alter table acad.no_dues_certificate enable row level security;
revoke all on acad.no_dues_certificate from public, anon, authenticated;
grant select on acad.no_dues_certificate to authenticated;
grant all on acad.no_dues_certificate to service_role;
drop policy if exists tenant_isolation on acad.no_dues_certificate;
create policy tenant_isolation on acad.no_dues_certificate as restrictive for all using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists device_block on acad.no_dues_certificate;
create policy device_block on acad.no_dues_certificate as restrictive for all using ((select app.not_device())) with check ((select app.not_device()));
drop policy if exists nd_read on acad.no_dues_certificate;
create policy nd_read on acad.no_dues_certificate for select using ((select app.grad_reader()) or app.owns_student(student_id));

insert into comms.notification_event_type (key, label, urgent, channels, sort) values ('no_dues', 'No dues certificate', false, '{email}', 58) on conflict (key) do nothing;

/* every department in use is clear: the request closes and the certificate is made. The caller holds the lock on the request */
create or replace function app._no_dues_finish(p_request bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare r acad.no_dues_request; s public.student; v_year text; v_no text; v_prog text;
begin
  select * into r from acad.no_dues_request where id = p_request;
  if r.id is null or r.status <> 'open' then return; end if;
  if not exists (select 1 from acad.no_dues_item i join acad.clearance_dept d on d.id = i.dept_id and d.active where i.request_id = p_request)
     or exists (select 1 from acad.no_dues_item i join acad.clearance_dept d on d.id = i.dept_id and d.active where i.request_id = p_request and i.status <> 'clear') then return; end if;
  select * into s from public.student where id = r.student_id;
  select p.name into v_prog from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id join public.programme p on p.id = c.programme_id
   where e.student_id = s.id order by e.academic_year_id desc limit 1;
  v_year := to_char(now() at time zone 'Asia/Kolkata', 'YYYY');
  perform pg_advisory_xact_lock(hashtext('no-dues-serial'), r.school_id::int);
  select 'ND-' || v_year || '-' || lpad((coalesce(max(substring(c.number from '[0-9]+$')::int), 0) + 1)::text, 5, '0') into v_no
    from acad.no_dues_certificate c where c.school_id = r.school_id and c.number like 'ND-' || v_year || '-%';
  update acad.no_dues_request set status = 'closed' where id = p_request;
  insert into acad.no_dues_certificate (school_id, request_id, student_id, number, snapshot)
  values (r.school_id, p_request, s.id, v_no, jsonb_build_object('name', s.full_name, 'admission_no', s.admission_no, 'reg_no', s.university_reg_no, 'programme', v_prog, 'purpose', r.purpose,
    'departments', (select jsonb_agg(d.name order by d.sort, d.id) from acad.no_dues_item i join acad.clearance_dept d on d.id = i.dept_id and d.active where i.request_id = p_request)));
  perform app.grad_audit(r.school_id, 'added', 'No dues certificate', p_request, v_no || ': ' || s.full_name, array['number']);
  perform public.notify_safe(r.school_id, 'no_dues', 'no-dues-done:' || p_request, null, null, s.id, '{}'::jsonb, 'No dues certificate ready',
    'Every department has cleared you. Your certificate is ' || v_no || '.', '/dashboard/certificates');
end $$;

-- a row for every department in use, the automatic check on rows nobody has decided, and the finish
create or replace function app._nd_fill(p_request bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare r acad.no_dues_request;
begin
  select * into r from acad.no_dues_request where id = p_request for update;   -- two departments marking last at the same moment
  if r.id is null or r.status <> 'open' then return; end if;
  with dues as materialized (select o.source, sum(o.amount) amount, string_agg(o.note, '; ') note from app._clearance_dues(array[r.student_id]) o group by o.source)
  insert into acad.no_dues_item as i (school_id, request_id, student_id, dept_id, status, auto_amount, auto_note)
  select r.school_id, r.id, r.student_id, d.id, case when d.source = 'none' then 'pending' when du.source is not null then 'due' else 'clear' end, nullif(du.amount, 0), du.note
    from acad.clearance_dept d left join dues du on du.source = d.source where d.school_id = r.school_id and d.active
  on conflict (request_id, dept_id) do update set status = excluded.status, auto_amount = excluded.auto_amount, auto_note = excluded.auto_note where i.decided_at is null;
  update acad.no_dues_request set refreshed_at = now() where id = p_request;
  perform app._no_dues_finish(p_request);
end $$;

-- a department's mark on request rows, from any product (the caller checks the right)
create or replace function app._nd_set(p_items bigint[], p_status text, p_amount numeric, p_note text, p_in text) returns int
language plpgsql security definer set search_path = '' as $$
declare n int; v_note text := left(nullif(btrim(coalesce(p_note, '')), ''), 300); v_school bigint; q record;
begin
  if p_status is null or p_status not in ('clear', 'due', 'automatic') then raise exception 'Mark clear, due, or automatic'; end if;
  if p_status = 'due' and coalesce(p_amount, 0) <= 0 and v_note is null then raise exception 'Say what is due: an amount or a note'; end if;
  if p_amount is not null and p_amount < 0 then raise exception 'The amount cannot be negative'; end if;
  if cardinality(coalesce(p_items, '{}')) = 0 then return 0; end if;
  perform 1 from acad.no_dues_request x where x.id in (select i.request_id from acad.no_dues_item i where i.id = any(p_items)) order by x.id for update;
  if exists (select 1 from unnest(p_items) x left join acad.no_dues_item i on i.id = x left join acad.no_dues_request r on r.id = i.request_id where i.id is null or r.status <> 'open') then
    raise exception 'A row is not in an open request'; end if;
  if (select count(distinct i.school_id) from acad.no_dues_item i where i.id = any(p_items)) > 1 then raise exception 'Mark one campus at a time'; end if;
  update acad.no_dues_item i
     set status = case when p_status = 'automatic' then 'pending' else p_status end,
         amount = case when p_status = 'due' then p_amount end,
         note = case when p_status = 'automatic' then null else v_note end,
         decided_by = case when p_status <> 'automatic' and p_in in ('campustwin', 'ops') then app.my_staff_id() end,
         decided_user = case when p_status <> 'automatic' then auth.uid() end,
         decided_in = case when p_status <> 'automatic' then p_in end,
         decided_at = case when p_status <> 'automatic' then now() end
   where i.id = any(p_items);
  get diagnostics n = row_count;
  for q in select i.id, i.school_id, i.request_id, i.student_id, d.name, s.full_name from acad.no_dues_item i join acad.clearance_dept d on d.id = i.dept_id join public.student s on s.id = i.student_id where i.id = any(p_items) order by i.request_id, i.id loop
    if p_status = 'due' then
      perform public.notify_safe(q.school_id, 'no_dues', 'no-dues-due:' || q.id || ':' || md5(coalesce(p_amount::text, '') || coalesce(v_note, '')), null, null, q.student_id, '{}'::jsonb,
        'No dues: something is due', q.name || ' has marked something due. See what it is on your request.', '/dashboard/certificates');
    end if;
    perform app.grad_audit(q.school_id, 'changed', 'No dues request', q.request_id, q.full_name || ', ' || q.name || ': marked ' || p_status
      || case p_in when 'ops' then ' in Eternity Operations' when 'finance' then ' in Eternity Finance' when 'placement' then ' in Eternity Placement' else '' end || coalesce(': ' || v_note, ''), array['status']);
    perform app._nd_fill(q.request_id);
  end loop;
  return n;
end $$;
revoke all on function app._no_dues_finish(bigint), app._nd_fill(bigint), app._nd_set(bigint[], text, numeric, text, text) from public, anon, authenticated;

-- ------------------------------------------------------------ the shared functions, as they stood, with the requests added
CREATE OR REPLACE FUNCTION app._clr_rows(p_schools bigint[], p_sources text[], p_home text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'runs', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'batch', b.name, 'school_id', r.school_id, 'campus', sc.name,
                                                        'closes_on', r.closes_on, 'refreshed_at', r.refreshed_at) order by sc.name, b.name)
                        from acad.clearance_run r join acad.graduation_batch b on b.id = r.batch_id join public.school sc on sc.id = r.school_id
                       where r.school_id = any(p_schools) and r.status = 'open'), '[]'::jsonb)
      -- 1110: all single requests of a campus are one more list, after the batches
      || coalesce((select jsonb_agg(jsonb_build_object('id', -q.school_id, 'batch', 'No dues requests', 'school_id', q.school_id, 'campus', sc.name, 'closes_on', null, 'refreshed_at', q.seen) order by sc.name)
                     from (select r.school_id, min(r.refreshed_at) as seen from acad.no_dues_request r where r.school_id = any(p_schools) and r.status = 'open' group by r.school_id) q
                     join public.school sc on sc.id = q.school_id), '[]'::jsonb),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
          'id', i.id, 'run_id', i.run_id, 'school_id', i.school_id, 'student_id', s.id, 'name', s.full_name,
          'admission_no', coalesce(s.university_reg_no, s.admission_no), 'dept', d.name, 'source', d.source,
          'status', i.status, 'amount', coalesce(i.amount, i.auto_amount), 'note', coalesce(i.note, i.auto_note),
          'auto_amount', i.auto_amount, 'auto_note', i.auto_note, 'manual', i.decided_at is not null, 'by', i.decided_in, 'at', i.decided_at)
          order by s.full_name, d.sort)
        from acad.clearance_item i
        join acad.clearance_run r on r.id = i.run_id and r.status = 'open'
        join acad.clearance_dept d on d.id = i.dept_id and d.active
        join public.student s on s.id = i.student_id
       where i.school_id = any(p_schools) and d.source = any(p_sources) and app._clr_home(d.source, d.school_id) = p_home), '[]'::jsonb)
      -- 1110: a row of a single request has a number below zero, so it never meets a batch row
      || coalesce((select jsonb_agg(jsonb_build_object(
          'id', -i.id, 'run_id', -i.school_id, 'school_id', i.school_id, 'student_id', s.id, 'name', s.full_name,
          'admission_no', coalesce(s.university_reg_no, s.admission_no), 'dept', d.name, 'source', d.source, 'purpose', r.purpose,
          'status', i.status, 'amount', coalesce(i.amount, i.auto_amount), 'note', coalesce(i.note, i.auto_note),
          'auto_amount', i.auto_amount, 'auto_note', i.auto_note, 'manual', i.decided_at is not null, 'by', i.decided_in, 'at', i.decided_at)
          order by s.full_name, d.sort)
        from acad.no_dues_item i
        join acad.no_dues_request r on r.id = i.request_id and r.status = 'open'
        join acad.clearance_dept d on d.id = i.dept_id and d.active
        join public.student s on s.id = i.student_id
       where i.school_id = any(p_schools) and d.source = any(p_sources) and app._clr_home(d.source, d.school_id) = p_home), '[]'::jsonb))
$function$;

CREATE OR REPLACE FUNCTION app._clr_items_ok(p_items bigint[], p_schools bigint[], p_sources text[], p_home text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select cardinality(coalesce(p_items, '{}')) > 0 and not exists (
    select 1 from unnest(p_items) x
      left join acad.clearance_item i on i.id = x
      left join acad.clearance_dept d on d.id = i.dept_id
     where (x is null or x >= 0) and   -- 1110: rows of single requests are below zero and checked next
           (i.id is null or not (i.school_id = any(p_schools)) or not (d.source = any(p_sources)) or app._clr_home(d.source, d.school_id) is distinct from p_home))
  and not exists (
    select 1 from unnest(p_items) x
      left join acad.no_dues_item i on i.id = -x
      left join acad.clearance_dept d on d.id = i.dept_id
     where x < 0 and (i.id is null or not (i.school_id = any(p_schools)) or not (d.source = any(p_sources)) or app._clr_home(d.source, d.school_id) is distinct from p_home))
$function$;

CREATE OR REPLACE FUNCTION app._clr_set(p_items bigint[], p_status text, p_amount numeric, p_note text, p_in text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n int; v_note text := left(nullif(btrim(coalesce(p_note, '')), ''), 300); v_run bigint; v_school bigint; v_staff bigint;
begin
  -- 1110: rows of single no dues requests are below zero; they are marked in their own table, the rest go on as before
  if exists (select 1 from unnest(p_items) x where x < 0) then
    n := app._nd_set((select array_agg(-x) from unnest(p_items) x where x < 0), p_status, p_amount, p_note, p_in);
    return n + app._clr_set(coalesce((select array_agg(x) from unnest(p_items) x where x is null or x >= 0), '{}'), p_status, p_amount, p_note, p_in);
  end if;
  if p_status not in ('clear', 'due', 'automatic') then raise exception 'Mark clear, due, or automatic'; end if;
  if p_status = 'due' and coalesce(p_amount, 0) <= 0 and v_note is null then raise exception 'Say what is due: an amount or a note'; end if;
  if p_amount is not null and p_amount < 0 then raise exception 'The amount cannot be negative'; end if;
  if cardinality(coalesce(p_items, '{}')) = 0 then return 0; end if;
  if exists (select 1 from unnest(p_items) x left join acad.clearance_item i on i.id = x left join acad.clearance_run r on r.id = i.run_id
             where i.id is null or r.status <> 'open') then
    raise exception 'A row is not in an open clearance';
  end if;
  if (select count(distinct i.school_id) from acad.clearance_item i where i.id in (select unnest(p_items))) > 1 then
    raise exception 'Mark one campus at a time';
  end if;
  -- a CampusTwin staff member is named on the row (Operations people are CampusTwin staff); Finance and Placement people by login
  v_staff := case when p_in in ('campustwin', 'ops') then app.my_staff_id() end;
  perform set_config('audit.quiet', 'on', true);
  update acad.clearance_item i
     set status = case when p_status = 'automatic' then 'pending' else p_status end,
         amount = case when p_status = 'due' then p_amount end,
         note = case when p_status = 'automatic' then null else v_note end,
         decided_by = case when p_status = 'automatic' then null else v_staff end,
         decided_user = case when p_status = 'automatic' then null else auth.uid() end,
         decided_in = case when p_status = 'automatic' then null else p_in end,
         decided_at = case when p_status = 'automatic' then null else now() end
   where i.id in (select unnest(p_items));
  get diagnostics n = row_count;
  perform set_config('audit.quiet', 'off', true);
  select min(i.run_id), min(i.school_id) into v_run, v_school from acad.clearance_item i where i.id in (select unnest(p_items));
  if p_status = 'automatic' then perform app.clearance_fill(v_run); end if;
  perform app.grad_audit(v_school, 'changed', 'Clearance for students', v_run,
    'Marked ' || p_status || ' for ' || n || ' row' || case when n = 1 then '' else 's' end
    || case p_in when 'ops' then ' in Eternity Operations' when 'finance' then ' in Eternity Finance' when 'placement' then ' in Eternity Placement' else '' end
    || coalesce(': ' || v_note, ''), array['status']);
  return n;
end $function$;

CREATE OR REPLACE FUNCTION app._clr_refresh(p_schools bigint[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v bigint;
begin
  for v in select r.id from acad.clearance_run r where r.school_id = any(p_schools) and r.status = 'open'
             and (r.refreshed_at is null or r.refreshed_at < now() - interval '2 minutes') order by r.id limit 20 loop
    perform app.clearance_fill(v);
  end loop;
  -- 1110: the single requests, the longest waiting first
  for v in select r.id from acad.no_dues_request r where r.school_id = any(p_schools) and r.status = 'open'
             and (r.refreshed_at is null or r.refreshed_at < now() - interval '2 minutes') order by r.refreshed_at nulls first, r.id limit 60 loop
    perform app._nd_fill(v);
  end loop;
end $function$;

CREATE OR REPLACE FUNCTION app._ops_clr_scope(p_area text, p_write boolean)
 RETURNS bigint[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_school bigint := public.current_school_id(); v_all boolean;
begin
  if p_area not in ('hostel', 'mess', 'transport') or app.my_staff_id() is null or v_school is null then return '{}'; end if;
  v_all := p_area = any(app.ops_head_areas(p_write));
  if v_all then return array[-1]::bigint[]; end if;        -- every student of the campus
  if p_area = 'hostel' then
    return coalesce((select array_agg(distinct i.student_id) from acad.clearance_item i join acad.clearance_run r on r.id = i.run_id and r.status = 'open'
                      where i.school_id = v_school and app.opsb_sees_student(i.student_id, case when p_write then 'staff' else 'viewer' end)), '{}')
      || coalesce((select array_agg(distinct r.student_id) from acad.no_dues_request r   -- 1110
                      where r.school_id = v_school and r.status = 'open' and app.opsb_sees_student(r.student_id, case when p_write then 'staff' else 'viewer' end)), '{}');
  elsif p_area = 'mess' then
    if p_write and not exists (select 1 from ops.ops_unit u where u.id = any(app.my_ops_unit_ids('staff')) and app.ops_area(u.kind) = 'mess') then return '{}'; end if;
    return app.opsg_mess_student_ids();
  end if;
  return '{}';
end $function$;

CREATE OR REPLACE FUNCTION public.ops_clearance_mark(p_area text, p_items bigint[], p_status text, p_amount numeric DEFAULT NULL::numeric, p_note text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_school bigint := public.current_school_id(); v_write bigint[];
begin
  if p_area not in ('hostel', 'mess', 'transport') then raise exception 'Choose hostel, mess or transport'; end if;
  v_write := app._ops_clr_scope(p_area, true);
  if cardinality(v_write) = 0 then raise exception 'You cannot mark % clearance', p_area; end if;
  if not app._clr_items_ok(p_items, array[v_school], array[p_area], 'ops') then raise exception 'A row is not a % clearance row of this campus', p_area; end if;
  if v_write <> array[-1]::bigint[] and exists (select 1 from acad.clearance_item i where i.id = any(p_items) and not (i.student_id = any(v_write))) then
    raise exception 'You can mark only the students you look after';
  end if;
  if v_write <> array[-1]::bigint[] and exists (select 1 from acad.no_dues_item i where -i.id = any(p_items) and not (i.student_id = any(v_write))) then   -- 1110
    raise exception 'You can mark only the students you look after';
  end if;
  return app._clr_set(p_items, p_status, p_amount, p_note, 'ops');
end $function$;

-- ------------------------------------------------------------ the student
create or replace function public.no_dues_ask(p_purpose text, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_student bigint := app.me_student(); v_run bigint; v_note text := nullif(btrim(coalesce(p_note, '')), ''); s public.student; v_dept bigint; r record;
begin
  if not coalesce(app.not_device(), false) or v_student is null or not coalesce(public.is_higher_ed(v_school), false) then raise exception 'Students of colleges and universities ask for no dues'; end if;
  select * into s from public.student where id = v_student and school_id = v_school;
  if s.id is null then raise exception 'Students of colleges and universities ask for no dues'; end if;
  if p_purpose is null or p_purpose not in ('leaving', 'transfer', 'certificate') then raise exception 'Choose why you need it'; end if;
  if char_length(v_note) > 300 then raise exception 'Keep the note under 300 letters'; end if;
  perform 1 from public.student where id = v_student for no key update;
  if exists (select 1 from acad.no_dues_request where student_id = v_student and status = 'open') then raise exception 'You already have a request open'; end if;
  if (select count(*) from acad.no_dues_request where student_id = v_student and opened_at > now() - interval '1 day') >= 3 then raise exception 'You have asked three times today. Ask again tomorrow'; end if;
  perform app.seed_clearance_depts(v_school);
  if not exists (select 1 from acad.clearance_dept d where d.school_id = v_school and d.active) then raise exception 'Your institution has not set the departments yet. Ask the office'; end if;
  insert into acad.no_dues_request (school_id, student_id, purpose, note) values (v_school, v_student, p_purpose, v_note) returning id into v_run;
  perform app.grad_audit(v_school, 'added', 'No dues request', v_run, s.full_name, array['purpose']);
  perform app._nd_fill(v_run);
  -- tell the people who mark by hand here in CampusTwin: the named ones and those in the chosen positions, a head of department only for their own students
  select p.department_id into v_dept from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id join public.programme p on p.id = c.programme_id
   where e.student_id = v_student order by e.academic_year_id desc limit 1;
  for r in select distinct w.staff_id from acad.no_dues_item i join acad.clearance_dept d on d.id = i.dept_id and d.active
             cross join lateral (
               select x as staff_id from unnest(d.staff_ids) x
               union select p.staff_id from public.staff_position p join public.position_title t on t.id = p.title_id
                where p.school_id = v_school and t.access_type = any(d.access_types) and t.scope_level = 'campus'
                  and p.starts_on <= (now() at time zone 'Asia/Kolkata')::date and (p.ends_on is null or p.ends_on >= (now() at time zone 'Asia/Kolkata')::date)
                  and (t.access_type <> 'dept_head' or p.department_id is null or v_dept is null or p.department_id = v_dept)) w
            where i.request_id = v_run and i.status = 'pending' and app._clr_home(d.source, d.school_id) = 'campustwin' limit 30 loop
    perform public.notify_safe(v_school, 'no_dues', 'no-dues-new:' || v_run, null, r.staff_id, null, '{}'::jsonb, 'No dues request',
      s.full_name || ' (' || s.admission_no || ') needs your department to clear them.', '/dashboard/graduation?tab=nodues');
  end loop;
  return v_run;
end $$;

create or replace function public.no_dues_withdraw(p_run bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_student bigint := app.me_student(); r acad.no_dues_request;
begin
  select * into r from acad.no_dues_request where id = p_run and student_id = v_student and school_id = public.current_school_id() for update;
  if r.id is null or not coalesce(app.not_device(), false) then raise exception 'This is not your request'; end if;
  if r.status <> 'open' then raise exception 'This request is already finished'; end if;
  update acad.no_dues_request set status = 'closed', withdrawn_at = now() where id = p_run;
  perform app.grad_audit(r.school_id, 'changed', 'No dues request', p_run, 'Withdrawn by the student', array['status']);
end $$;

/* look at the dues again: the student for their own request, or anyone who marks clearance */
create or replace function public.no_dues_check(p_run bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
declare r acad.no_dues_request;
begin
  select * into r from acad.no_dues_request where id = p_run and school_id = public.current_school_id();
  if r.id is null or not coalesce(app.not_device(), false) or not (r.student_id is not distinct from app.me_student() or coalesce(app.clearance_any(), false)) then raise exception 'This is not your request'; end if;
  if r.status = 'open' then perform app._nd_fill(p_run); end if;
  return exists (select 1 from acad.no_dues_certificate c where c.request_id = p_run);
end $$;

create or replace function public.my_no_dues() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'purpose', r.purpose, 'note', r.note, 'asked', r.opened_at, 'checked', r.refreshed_at,
      'state', case when r.withdrawn_at is not null then 'withdrawn' when c.cancelled_at is not null then 'cancelled' when c.id is not null then 'done' else 'open' end,
      'cert', case when c.id is not null then jsonb_build_object('number', c.number, 'token', c.verify_token, 'issued', c.issued_at, 'cancelled', c.cancel_reason, 'snapshot', c.snapshot) end,
      'items', coalesce((select jsonb_agg(jsonb_build_object('dept', d.name, 'status', i.status, 'amount', coalesce(i.amount, i.auto_amount), 'note', coalesce(i.note, i.auto_note)) order by d.sort, d.id)
                          from acad.no_dues_item i join acad.clearance_dept d on d.id = i.dept_id where i.request_id = r.id and (d.active or r.status = 'closed')), '[]'::jsonb)) order by r.id desc), '[]'::jsonb)
  from acad.no_dues_request r left join acad.no_dues_certificate c on c.request_id = r.id
  where r.student_id = app.me_student() and r.school_id = public.current_school_id() and app.not_device()
$$;

-- ------------------------------------------------------------ the departments and the office
create or replace function public.no_dues_requests() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_reader boolean := coalesce(app.grad_reader(), false); v_office boolean := coalesce(app.is_office(), false);
begin
  if not coalesce(app.not_device(), false) or not coalesce(app.clearance_any(), false) then raise exception 'Only clearance departments and the Registrar see no dues requests'; end if;
  return (
    with dept as materialized (select d.*, app.clearance_marks(d.id) as mine, app._clr_home(d.source, d.school_id) as home from acad.clearance_dept d where d.school_id = v_school),
    runs as materialized (select r.* from acad.no_dues_request r where r.school_id = v_school and r.withdrawn_at is null order by (r.status = 'open') desc, r.id desc limit 500)
    select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'student_id', s.id, 'name', s.full_name, 'admission_no', coalesce(s.university_reg_no, s.admission_no), 'photo', s.photo_path, 'gender', s.gender,
        'purpose', r.purpose, 'note', r.note, 'asked', r.opened_at, 'state', case when c.cancelled_at is not null then 'cancelled' when c.id is not null then 'done' else 'open' end,
        'cert', case when c.id is not null and v_reader then jsonb_build_object('id', c.id, 'number', c.number, 'token', c.verify_token, 'issued', c.issued_at, 'cancelled', c.cancel_reason, 'snapshot', c.snapshot) end,
        'items', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'dept_id', d.id, 'dept', d.name, 'status', i.status, 'home', d.home, 'can', d.mine, 'manual', i.decided_at is not null,
                     'amount', case when d.mine or v_office then coalesce(i.amount, i.auto_amount) end, 'note', case when d.mine or v_reader then coalesce(i.note, i.auto_note) end) order by d.sort, d.id), '[]'::jsonb)
                    from acad.no_dues_item i join dept d on d.id = i.dept_id where i.request_id = r.id and (d.active or r.status = 'closed'))) order by (r.status = 'open') desc, r.id desc), '[]'::jsonb)
    from runs r join public.student s on s.id = r.student_id left join acad.no_dues_certificate c on c.request_id = r.id);
end $$;

/* a department marks its own rows; the ones kept in another product are marked there */
create or replace function public.no_dues_mark(p_items bigint[], p_status text, p_amount numeric default null, p_note text default null) returns int
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(app.not_device(), false) or cardinality(coalesce(p_items, '{}')) = 0
     or exists (select 1 from unnest(p_items) x left join acad.no_dues_item i on i.id = x and i.school_id = public.current_school_id() where i.id is null or not coalesce(app.clearance_marks(i.dept_id), false)) then
    raise exception 'You can mark only your own department'; end if;
  return app._nd_set(p_items, p_status, p_amount, p_note, 'campustwin');
end $$;

create or replace function public.no_dues_cancel(p_cert bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); c acad.no_dues_certificate; v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not coalesce(app.not_device(), false) or not coalesce(app.grad_admin(), false) then raise exception 'Only the Registrar, the Controller of Examinations or the head cancel a certificate'; end if;
  if char_length(v_reason) not between 3 and 300 then raise exception 'Give the reason'; end if;
  select * into c from acad.no_dues_certificate where id = p_cert and school_id = v_school for update;
  if c.id is null then raise exception 'Unknown certificate'; end if;
  if c.cancelled_at is not null then raise exception 'This certificate is already cancelled'; end if;
  update acad.no_dues_certificate set cancelled_at = now(), cancelled_by = app.my_staff_id(), cancel_reason = v_reason where id = p_cert;
  perform app.grad_audit(v_school, 'changed', 'No dues certificate', p_cert, c.number || ' cancelled: ' || v_reason, array['cancelled']);
  perform public.notify_safe(v_school, 'no_dues', 'no-dues-off:' || p_cert, null, null, c.student_id, '{}'::jsonb, 'No dues certificate cancelled', c.number || ' is not valid any more: ' || v_reason, '/dashboard/certificates');
end $$;

/* the public check from the printed code */
create or replace function public.verify_no_dues(p_token text)
returns table (valid boolean, number text, student_name text, programme text, issued_on date, school_name text)
language sql stable security definer set search_path = '' as $$
  select c.cancelled_at is null, c.number, c.snapshot ->> 'name', c.snapshot ->> 'programme', (c.issued_at at time zone 'Asia/Kolkata')::date, sc.name
  from acad.no_dues_certificate c join public.school sc on sc.id = c.school_id
  where c.verify_token = p_token and length(p_token) between 20 and 64;
$$;

revoke all on function public.no_dues_ask(text, text), public.no_dues_withdraw(bigint), public.no_dues_check(bigint), public.my_no_dues(), public.no_dues_requests(), public.no_dues_mark(bigint[], text, numeric, text), public.no_dues_cancel(bigint, text) from public, anon;
grant execute on function public.no_dues_ask(text, text), public.no_dues_withdraw(bigint), public.no_dues_check(bigint), public.my_no_dues(), public.no_dues_requests(), public.no_dues_mark(bigint[], text, numeric, text), public.no_dues_cancel(bigint, text) to authenticated;
revoke all on function public.verify_no_dues(text) from public;
grant execute on function public.verify_no_dues(text) to anon, authenticated;
notify pgrst, 'reload schema';
