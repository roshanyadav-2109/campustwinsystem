-- Eternity Desk, email addresses by purpose and keyword routing (builds on 0357-0359).
--
-- One click gives an institution a standard set of inbound addresses, each with its own owner team, request type, default priority and visibility:
--   support, academic, administration, finance, hr, it, exams, admissions, hostel, transport, library, registrar (open),
--   grievance, icc, antiragging, scst (confidential, statutory workflows). Address = <purpose>.<organisation code>@mail.campustwin.org.
--   * the four confidential addresses are ALWAYS confidential (a trigger forces it) and never use keyword routing;
--   * the general support address (and the plain <code>@ address) uses editable keyword/sender rules; no match goes to the triage team;
--     a known staff sender gets the staff request type; no learning, only rules;
--   * every email-born ticket records the address it came to and the rule that routed it; a report counts mail and requests per address.
-- Takes the LIVE definitions of desk._mail_deliver and desk.mail_alias_check and adds to them. Idempotent.
begin;

-- ------------------------------------------------------------ address columns
alter table desk.mail_alias add column if not exists purpose text check (purpose is null or purpose ~ '^[a-z0-9]{2,30}$');
alter table desk.mail_alias add column if not exists standard boolean not null default false;
alter table desk.mail_alias add column if not exists smart boolean not null default false;
alter table desk.mail_alias add column if not exists default_priority text check (default_priority is null or default_priority in ('low', 'normal', 'high', 'urgent'));
alter table desk.mail_alias add column if not exists staff_type_id bigint;
alter table desk.mail_alias add column if not exists forward_from text check (forward_from is null or (char_length(forward_from) <= 254 and forward_from ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'));
create unique index if not exists mail_alias_purpose on desk.mail_alias (org_id, purpose) where purpose is not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'desk.mail_alias'::regclass and conname = 'mail_alias_staff_type_fk') then
    alter table desk.mail_alias add constraint mail_alias_staff_type_fk foreign key (org_id, staff_type_id) references desk.ticket_type (org_id, id) on delete set null (staff_type_id);
  end if;
end $$;

alter table desk.mail_settings add column if not exists triage_team_id bigint;
alter table desk.mail_settings add column if not exists staff_domains text[] not null default '{}' check (cardinality(staff_domains) <= 20);
alter table desk.mail_settings add column if not exists staff_emails text[] not null default '{}' check (cardinality(staff_emails) <= 500);
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'desk.mail_settings'::regclass and conname = 'mail_settings_triage_fk') then
    alter table desk.mail_settings add constraint mail_settings_triage_fk foreign key (org_id, triage_team_id) references desk.team_unit (org_id, id) on delete set null (triage_team_id);
  end if;
end $$;

-- ------------------------------------------------------------ routing rules for general addresses
create table if not exists desk.mail_rule (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 80),
  sort          integer not null default 100 check (sort between 0 and 100000),
  match_in      text not null default 'subject_body' check (match_in in ('subject', 'subject_body', 'sender')),
  words         text[] not null check (cardinality(words) between 1 and 40),
  sender_scope  text not null default 'anyone' check (sender_scope in ('anyone', 'staff', 'not_staff')),
  team_id       bigint,
  type_id       bigint,
  staff_type_id bigint,
  priority      text check (priority is null or priority in ('low', 'normal', 'high', 'urgent')),
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (org_id, name),
  unique (org_id, id)
);
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'desk.mail_rule'::regclass and conname = 'mail_rule_team_fk') then
    alter table desk.mail_rule add constraint mail_rule_team_fk foreign key (org_id, team_id) references desk.team_unit (org_id, id) on delete set null (team_id);
    alter table desk.mail_rule add constraint mail_rule_type_fk foreign key (org_id, type_id) references desk.ticket_type (org_id, id) on delete set null (type_id);
    alter table desk.mail_rule add constraint mail_rule_staff_type_fk foreign key (org_id, staff_type_id) references desk.ticket_type (org_id, id) on delete set null (staff_type_id);
  end if;
end $$;

-- words are stored lower-case, trimmed, de-duplicated; each 2 to 60 characters (a trailing * means "starts with")
create or replace function desk._mail_rule_clean() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.words := (select coalesce(array_agg(w order by o), '{}') from (
                  select w, min(o) o from (select lower(regexp_replace(btrim(x), '\s+', ' ', 'g')) w, o from unnest(new.words) with ordinality u(x, o)) q
                   where w <> '' group by w) z);
  if cardinality(new.words) = 0 then raise exception 'Give at least one word or phrase'; end if;
  if exists (select 1 from unnest(new.words) w where char_length(w) not between 2 and 60) then raise exception 'Each word or phrase must be 2 to 60 characters'; end if;
  if tg_op = 'UPDATE' and new.org_id <> old.org_id then raise exception 'A rule cannot move to another organisation'; end if;
  return new;
end $$;
drop trigger if exists mail_rule_clean on desk.mail_rule;
create trigger mail_rule_clean before insert or update on desk.mail_rule for each row execute function desk._mail_rule_clean();

-- ------------------------------------------------------------ which tickets came to which address, and why they went where they did
alter table desk.ticket add column if not exists mail_alias_id bigint references desk.mail_alias(id) on delete set null;
alter table desk.ticket add column if not exists mail_to text;
alter table desk.ticket add column if not exists route_rule_id bigint references desk.mail_rule(id) on delete set null;
alter table desk.ticket add column if not exists route_note text;
create index if not exists ticket_mail_alias on desk.ticket (org_id, mail_alias_id) where mail_alias_id is not null;

-- ------------------------------------------------------------ alias guard (LIVE definition + purpose rules)
create or replace function desk.mail_alias_check() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.local_part in ('reply', 'postmaster', 'abuse', 'admin', 'root', 'noreply', 'no-reply', 'mailer-daemon', 'hostmaster', 'webmaster', 'security') then
    raise exception 'That address name is reserved';
  end if;
  -- an organisation's default address is its public code; no one else may take it
  if exists (select 1 from desk.settings s where s.public_code = new.local_part and s.org_id <> new.org_id) then
    raise exception 'That address name is taken';
  end if;
  if tg_op = 'UPDATE' and (new.org_id <> old.org_id) then raise exception 'An address cannot move to another organisation'; end if;
  -- statutory and committee addresses are confidential whatever anyone sets, and cannot change purpose
  if tg_op = 'UPDATE' and old.purpose is distinct from new.purpose and (old.standard or old.purpose in ('grievance', 'icc', 'antiragging', 'scst')) then
    raise exception 'The purpose of a standard address cannot change';
  end if;
  if new.purpose in ('grievance', 'icc', 'antiragging', 'scst') then new.confidential := true; end if;
  -- confidential mail is never re-routed by keywords
  if new.confidential then new.smart := false; end if;
  return new;
end $$;

-- ------------------------------------------------------------ staff senders and routing
create or replace function desk._mail_is_staff(p_org uuid, p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select lower(btrim(p_email)) = any (s.staff_emails) or desk._mail_domain(p_email) = any (s.staff_domains)
                     from desk.mail_settings s where s.org_id = p_org), false)
$$;

-- Where a new mail goes: {team_id, type_id, priority, rule_id, note}.
--   * a plain address (not "smart"): its own team, type (the staff type for a known staff sender) and priority;
--   * a smart address (general support, or the bare organisation address): the first active rule that matches, in order;
--     nothing matches -> the triage team (and the staff request type when the sender is known staff).
create or replace function desk._mail_route(p_org uuid, p_alias bigint, p_subject text, p_body text, p_email text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a desk.mail_alias; s desk.mail_settings; r desk.mail_rule; v_staff boolean; v_text text; v_hay text; w text; v_w text; v_prefix boolean; v_hit boolean; v_type bigint; v_label text;
begin
  if p_alias is not null then select * into a from desk.mail_alias where id = p_alias and org_id = p_org; end if;
  select * into s from desk.mail_settings where org_id = p_org;
  v_staff := desk._mail_is_staff(p_org, p_email);
  v_label := case when a.id is null then 'the main address' else coalesce(nullif(a.label, ''), a.local_part) end;

  if a.id is not null and not (a.smart and not a.confidential) then
    v_type := case when v_staff and a.staff_type_id is not null then a.staff_type_id else a.type_id end;
    return jsonb_build_object('team_id', a.team_id, 'type_id', v_type, 'priority', a.default_priority, 'rule_id', null,
      'note', 'Sent to ' || v_label || case when v_staff and a.staff_type_id is not null then ', staff sender' else '' end);
  end if;

  v_text := lower(regexp_replace(coalesce(p_subject, '') || ' ' || left(coalesce(p_body, ''), 3000), '\s+', ' ', 'g'));
  for r in select * from desk.mail_rule where org_id = p_org and active order by sort, id loop
    if r.sender_scope = 'staff' and not v_staff then continue; end if;
    if r.sender_scope = 'not_staff' and v_staff then continue; end if;
    v_hay := case r.match_in when 'subject' then lower(coalesce(p_subject, '')) when 'sender' then lower(coalesce(p_email, '')) else v_text end;
    v_hit := false;
    foreach w in array r.words loop
      if r.match_in = 'sender' then
        v_hit := position(w in v_hay) > 0;
      else
        v_prefix := right(w, 1) = '*';
        v_w := case when v_prefix then left(w, -1) else w end;
        v_hit := v_hay ~ ('\m' || regexp_replace(v_w, '([\\.^$|?*+()\[\]{}])', '\\\1', 'g') || case when v_prefix then '' else '\M' end);
      end if;
      exit when v_hit;
    end loop;
    if v_hit then
      v_type := case when v_staff and r.staff_type_id is not null then r.staff_type_id else r.type_id end;
      return jsonb_build_object('team_id', r.team_id, 'type_id', v_type, 'priority', coalesce(r.priority, a.default_priority), 'rule_id', r.id,
        'note', 'Rule "' || r.name || '" on ' || v_label || case when v_staff then ', staff sender' else '' end);
    end if;
  end loop;

  return jsonb_build_object('team_id', coalesce(s.triage_team_id, a.team_id), 'type_id', case when v_staff then a.staff_type_id else a.type_id end,
    'priority', a.default_priority, 'rule_id', null,
    'note', 'No rule matched on ' || v_label || ': sent to triage' || case when v_staff and a.staff_type_id is not null then ' with the staff request type' else '' end);
end $$;

-- ------------------------------------------------------------ _mail_deliver (LIVE definition + routing)
CREATE OR REPLACE FUNCTION desk._mail_deliver(p_mail bigint, p_thread bigint, p_verified boolean)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare m desk.mail_message; a desk.mail_alias; t desk.ticket; st desk.settings; v_ticket bigint; v_req bigint;
        v_body text; v_name text; v_msg bigint; v_follow text; v_since timestamptz; v_type bigint; n integer := 0; e jsonb; v_conf boolean;
        rt jsonb; v_to text; v_prio text;
begin
  select * into m from desk.mail_message where id = p_mail;
  select * into st from desk.settings where org_id = m.org_id;
  if m.alias_id is not null then select * into a from desk.mail_alias where id = m.alias_id; end if;
  v_name := coalesce(nullif(btrim(m.author_name), ''), split_part(m.email, '@', 1));
  v_body := m.body;
  if char_length(v_body) > 7700 then v_body := left(v_body, 7700) || E'\n\n[Message shortened here. The full text is kept with the email record.]'; end if;
  if btrim(v_body) = '' then v_body := '(The email had no text. See the attachments, if any.)'; end if;

  insert into desk.requester (org_id, email, author_name, verified)
  values (m.org_id, m.email, left(v_name, 150), coalesce(p_verified, false))
  on conflict (org_id, email) do update set author_name = coalesce(desk.requester.author_name, excluded.author_name)
  returning id, verified into v_req, p_verified;

  v_ticket := p_thread;
  if v_ticket is not null then
    select * into t from desk.ticket where id = v_ticket and org_id = m.org_id;
    if t.merged_into is not null then v_ticket := t.merged_into; select * into t from desk.ticket where id = v_ticket and org_id = m.org_id; end if;
    if t.status in ('resolved', 'closed') then
      v_since := coalesce(t.closed_at, t.resolved_at, t.updated_at);
      if st.reopen_days = 0 or now() > v_since + make_interval(days => st.reopen_days) then v_follow := t.ref; v_ticket := null; end if;
    end if;
  end if;

  if v_ticket is null then
    -- 0360: where the mail came to, and which team and type it goes to (the address, or the routing rules for a general address)
    rt := desk._mail_route(m.org_id, m.alias_id, m.subject, m.body, m.email);
    v_type := nullif(rt ->> 'type_id', '')::bigint;
    v_to := coalesce(a.local_part, st.public_code) || '@mail.campustwin.org';
    insert into desk.ticket (org_id, number, subject, description, requester_name, requester_email, source, channel_ref, requester_verified, requester_id, type_id, team_id, confidential,
                             mail_alias_id, mail_to, route_rule_id, route_note)
    values (m.org_id, 0, left(coalesce(nullif(btrim(m.subject), ''), '(no subject)'), 200),
            case when v_follow is not null then 'Follows request ' || v_follow || E' (closed).\n\n' || left(v_body, 7700) else v_body end,
            left(v_name, 150), m.email, 'email', left(m.message_id, 200), coalesce(p_verified, false), v_req, v_type, nullif(rt ->> 'team_id', '')::bigint, coalesce(a.confidential, false) or m.confidential,
            a.id, v_to, nullif(rt ->> 'rule_id', '')::bigint, left(rt ->> 'note', 300))
    returning * into t;
    v_ticket := t.id;
    -- the address's own default priority wins over the request type's (the ticket trigger only applies the type's when the priority is still 'normal')
    v_prio := nullif(rt ->> 'priority', '');
    if v_prio is not null and t.priority is distinct from v_prio then
      update desk.ticket set priority = v_prio where id = t.id;
    end if;
  else
    v_msg := desk.add_requester_message(v_ticket, v_body, 'email', left(m.message_id, 200), null);
  end if;
  v_conf := t.confidential;

  -- attachments the Worker stored (kept under mail/att/..., never publicly addressable)
  if jsonb_array_length(m.payload) > 0 then
    for e in select * from jsonb_array_elements(m.payload) loop
      exit when n >= 10;
      continue when coalesce((e ->> 'size')::bigint, 0) < 1;
      insert into desk.attachment (org_id, ticket_id, message_id, r2_key, name, size, mime, sha256, uploader_kind, confidential)
      values (m.org_id, v_ticket, v_msg, e ->> 'key', left(regexp_replace(coalesce(e ->> 'name', 'file'), '[\r\n\/"]', '_', 'g'), 200), least((e ->> 'size')::bigint, 26214400)::integer,
              coalesce(e ->> 'mime', 'application/octet-stream'), case when (e ->> 'sha256') ~ '^[0-9a-f]{64}$' then e ->> 'sha256' end, 'email', v_conf)
      on conflict (r2_key) do nothing;
      n := n + 1;
    end loop;
  end if;
  if cardinality(m.dropped) > 0 then
    begin
      insert into desk.message (org_id, ticket_id, author_kind, author_name, body, internal)
      values (m.org_id, v_ticket, 'agent', 'Email intake', 'Some attachments were not kept: ' || array_to_string(m.dropped, '; '), true);
    exception when others then null; end;
  end if;

  update desk.mail_message set ticket_id = v_ticket, desk_message_id = v_msg, disposition = 'delivered', hint_ticket_id = null where id = p_mail;
  update desk.mail_review set status = 'approved', decided_by = auth.uid(), decided_at = now() where mail_message_id = p_mail and status = 'pending';
  return v_ticket;
end $$;

-- ------------------------------------------------------------ one click: the standard addresses
create or replace function desk.mail_setup_standard(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_code text; x jsonb; v_team bigint; v_type bigint; v_staff bigint; v_wf bigint; v_local text; tn text;
  n_alias integer := 0; n_skip integer := 0; n_rules integer := 0; v_triage bigint;
begin
  if desk.role(p_org) is distinct from 'admin' then raise exception 'Only a desk admin can set up the standard addresses'; end if;
  select s.public_code into v_code from desk.settings s where s.org_id = p_org;
  if v_code is null then raise exception 'Set up the help desk first'; end if;

  foreach tn in array array['Triage desk', 'Academic office', 'Admin office', 'Accounts and fees', 'HR desk', 'IT desk', 'Examination cell', 'Admissions office', 'Hostel office',
                            'Transport office', 'Library', 'Registrar office', 'Grievance cell', 'Internal Committee', 'Anti-Ragging Cell', 'SC/ST Cell'] loop
    insert into desk.team_unit (org_id, name, department) values (p_org, tn, tn) on conflict (org_id, name) do nothing;
  end loop;
  select id into v_triage from desk.team_unit where org_id = p_org and name = 'Triage desk';

  -- the usual request types, if the organisation has none yet; then the types these addresses need
  if not exists (select 1 from desk.ticket_type where org_id = p_org) then perform desk.install_starter(p_org); end if;
  for x in select * from jsonb_array_elements($j$[
    {"name":"Academic query","kind":"request","audience":"student","team":"Academic office","desc":"Courses, timetable, attendance, syllabus and other academic matters."},
    {"name":"Admission enquiry","kind":"request","audience":"anyone","team":"Admissions office","desc":"Admission process, eligibility, forms and fees for new students."},
    {"name":"Library request","kind":"request","audience":"anyone","team":"Library","desc":"Books, membership, fines and library access."},
    {"name":"Student grievance","kind":"grievance","audience":"student","team":"Grievance cell","desc":"A formal grievance, handled by the Students Grievance Redressal Committee.","wf":"ugc_sgrc","conf":true},
    {"name":"Internal Committee complaint (POSH)","kind":"grievance","audience":"anyone","team":"Internal Committee","desc":"A complaint to the Internal Committee. Confidential.","wf":"icc","conf":true},
    {"name":"Ragging complaint","kind":"grievance","audience":"anyone","team":"Anti-Ragging Cell","desc":"A complaint of ragging. Anyone may complain; anonymous is allowed.","wf":"anti_ragging","conf":true,"anon":true},
    {"name":"SC/ST cell complaint","kind":"grievance","audience":"anyone","team":"SC/ST Cell","desc":"A complaint to the SC/ST cell. Confidential.","wf":"sc_st_cell","conf":true}]$j$::jsonb) loop
    select id into v_team from desk.team_unit where org_id = p_org and name = x ->> 'team';
    v_wf := case when x ? 'wf' then desk.install_template(p_org, x ->> 'wf') end;
    insert into desk.ticket_type (org_id, name, kind, description, audience, confidential, anonymous_allowed, default_team_id, workflow_id)
    values (p_org, x ->> 'name', x ->> 'kind', x ->> 'desc', x ->> 'audience', coalesce((x ->> 'conf')::boolean, false), coalesce((x ->> 'anon')::boolean, false), v_team, v_wf)
    on conflict (org_id, name) do nothing;
    if v_wf is not null then update desk.ticket_type set workflow_id = v_wf where org_id = p_org and name = x ->> 'name' and workflow_id is null; end if;
  end loop;

  insert into desk.mail_settings (org_id, triage_team_id) values (p_org, v_triage)
  on conflict (org_id) do update set triage_team_id = coalesce(desk.mail_settings.triage_team_id, excluded.triage_team_id);

  -- p purpose, l label, t team, ty type, st staff type, pr default priority, c confidential, sm keyword routing
  for x in select * from jsonb_array_elements($j$[
    {"p":"support","l":"General support","t":"Triage desk","st":"Admin request","sm":true},
    {"p":"academic","l":"Academic office","t":"Academic office","ty":"Academic query"},
    {"p":"administration","l":"Administration","t":"Admin office","ty":"Admin request","st":"Admin request"},
    {"p":"finance","l":"Finance and accounts (fees, refunds, payments)","t":"Accounts and fees","ty":"Fee query","st":"Reimbursement or vendor query"},
    {"p":"hr","l":"HR (staff)","t":"HR desk","ty":"HR query","st":"HR query"},
    {"p":"it","l":"IT support","t":"IT desk","ty":"IT support","st":"IT support"},
    {"p":"exams","l":"Examinations","t":"Examination cell","ty":"Exam query"},
    {"p":"admissions","l":"Admissions","t":"Admissions office","ty":"Admission enquiry"},
    {"p":"hostel","l":"Hostel","t":"Hostel office","ty":"Hostel request"},
    {"p":"transport","l":"Transport","t":"Transport office","ty":"Transport request"},
    {"p":"library","l":"Library","t":"Library","ty":"Library request"},
    {"p":"registrar","l":"Registrar and certificates","t":"Registrar office","ty":"Certificate or letter request"},
    {"p":"grievance","l":"Student grievance (statutory)","t":"Grievance cell","ty":"Student grievance","pr":"normal","c":true},
    {"p":"icc","l":"Internal Committee (POSH)","t":"Internal Committee","ty":"Internal Committee complaint (POSH)","pr":"high","c":true},
    {"p":"antiragging","l":"Anti-ragging","t":"Anti-Ragging Cell","ty":"Ragging complaint","pr":"urgent","c":true},
    {"p":"scst","l":"SC/ST cell","t":"SC/ST Cell","ty":"SC/ST cell complaint","pr":"high","c":true}]$j$::jsonb) loop
    continue when exists (select 1 from desk.mail_alias where org_id = p_org and purpose = x ->> 'p');
    select id into v_team from desk.team_unit where org_id = p_org and name = x ->> 't';
    select id into v_type from desk.ticket_type where org_id = p_org and name = x ->> 'ty';
    select id into v_staff from desk.ticket_type where org_id = p_org and name = x ->> 'st';
    v_local := (x ->> 'p') || '.' || v_code;
    begin
      insert into desk.mail_alias (org_id, local_part, label, team_id, type_id, staff_type_id, default_priority, confidential, purpose, standard, smart)
      values (p_org, v_local, x ->> 'l', v_team, v_type, v_staff, x ->> 'pr', coalesce((x ->> 'c')::boolean, false), x ->> 'p', true, coalesce((x ->> 'sm')::boolean, false));
      n_alias := n_alias + 1;
    exception when unique_violation then n_skip := n_skip + 1; end;
  end loop;

  -- default keyword rules for the general address (first match wins; edit freely)
  for x in select * from jsonb_array_elements($j$[
    {"n":"Fees, refunds and receipts","s":10,"w":["fee","fees","refund","refunds","receipt","receipts","tuition","fee receipt","challan","dues","payment failed","scholarship"],"t":"Accounts and fees","ty":"Fee query"},
    {"n":"Exams and results","s":20,"w":["marks","marksheet","mark sheet","exam","exams","hall ticket","admit card","result","results","revaluation","re-evaluation","answer sheet","timetable","time table"],"t":"Examination cell","ty":"Exam query"},
    {"n":"Payslip and salary","s":30,"w":["payslip","pay slip","salary","form 16","provident fund"],"t":"HR desk","ty":"HR query"},
    {"n":"Staff leave","s":31,"w":["leave","leave application","casual leave"],"sc":"staff","t":"HR desk","ty":"HR query"},
    {"n":"Login and IT","s":40,"w":["wifi","wi-fi","password","login","log in","otp","email account","vpn","projector","printer"],"t":"IT desk","ty":"IT support"},
    {"n":"Certificates and records","s":50,"w":["bonafide","transcript","tc","transfer certificate","character certificate","migration certificate","no dues"],"t":"Registrar office","ty":"Certificate or letter request"},
    {"n":"Hostel and mess","s":60,"w":["hostel","mess","room","warden"],"t":"Hostel office","ty":"Hostel request"},
    {"n":"Bus and transport","s":70,"w":["bus","bus pass","route","transport"],"t":"Transport office","ty":"Transport request"},
    {"n":"Admissions","s":80,"w":["admission","admissions","prospectus","eligibility"],"t":"Admissions office","ty":"Admission enquiry"},
    {"n":"Library","s":85,"w":["library","borrow"],"t":"Library","ty":"Library request"}]$j$::jsonb) loop
    select id into v_team from desk.team_unit where org_id = p_org and name = x ->> 't';
    select id into v_type from desk.ticket_type where org_id = p_org and name = x ->> 'ty';
    insert into desk.mail_rule (org_id, name, sort, words, sender_scope, team_id, type_id)
    values (p_org, x ->> 'n', (x ->> 's')::int, (select array_agg(w) from jsonb_array_elements_text(x -> 'w') w), coalesce(x ->> 'sc', 'anyone'), v_team, v_type)
    on conflict (org_id, name) do nothing;
    if found then n_rules := n_rules + 1; end if;
  end loop;
  return jsonb_build_object('addresses', n_alias, 'skipped', n_skip, 'rules', n_rules);
end $$;

-- ------------------------------------------------------------ report: mail and requests per inbound address
create or replace function desk.report_mail_address(p_org uuid, p_from date, p_to date)
returns table (address text, label text, purpose text, confidential boolean, mails integer, held integer, ignored integer, requests integer, open_now integer, by_rule integer, to_triage integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not desk._can_report(p_org) then raise exception 'You cannot see reports'; end if;
  return query
  select coalesce(a.local_part, st.public_code) || '@mail.campustwin.org', coalesce(nullif(a.label, ''), 'Main address'), a.purpose, coalesce(a.confidential, false),
         (select count(*) from desk.mail_message m where m.org_id = p_org and m.direction = 'in' and m.alias_id is not distinct from a.id
             and (m.received_at at time zone 'Asia/Kolkata')::date between p_from and p_to)::int,
         (select count(*) from desk.mail_message m where m.org_id = p_org and m.direction = 'in' and m.alias_id is not distinct from a.id and m.disposition = 'held'
             and (m.received_at at time zone 'Asia/Kolkata')::date between p_from and p_to)::int,
         (select count(*) from desk.mail_message m where m.org_id = p_org and m.direction = 'in' and m.alias_id is not distinct from a.id and m.disposition in ('ignored_auto', 'blocked', 'duplicate')
             and (m.received_at at time zone 'Asia/Kolkata')::date between p_from and p_to)::int,
         (select count(*) from desk.ticket t where t.org_id = p_org and t.source = 'email' and t.mail_alias_id is not distinct from a.id and t.merged_into is null
             and (t.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to)::int,
         (select count(*) from desk.ticket t where t.org_id = p_org and t.source = 'email' and t.mail_alias_id is not distinct from a.id and t.merged_into is null
             and t.status not in ('resolved', 'closed'))::int,
         (select count(*) from desk.ticket t where t.org_id = p_org and t.source = 'email' and t.mail_alias_id is not distinct from a.id and t.route_rule_id is not null and t.merged_into is null
             and (t.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to)::int,
         (select count(*) from desk.ticket t where t.org_id = p_org and t.source = 'email' and t.mail_alias_id is not distinct from a.id and t.route_note like 'No rule matched%' and t.merged_into is null
             and (t.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to)::int
    from (select x.id, x.local_part, x.label, x.purpose, x.confidential from desk.mail_alias x where x.org_id = p_org
          union all select null::bigint, null::text, null::text, null::text, null::boolean) a
    cross join desk.settings st
   where st.org_id = p_org
   order by (a.id is null), a.purpose is null, a.local_part;
end $$;

-- ------------------------------------------------------------ rules and settings access
alter table desk.mail_rule enable row level security;
drop policy if exists mail_rule_read on desk.mail_rule;
create policy mail_rule_read on desk.mail_rule for select to authenticated using (desk.can_work(org_id));
drop policy if exists mail_rule_write on desk.mail_rule;
create policy mail_rule_write on desk.mail_rule for all to authenticated using (desk.has_role(org_id, 'desk_admin')) with check (desk.has_role(org_id, 'desk_admin'));
revoke all on desk.mail_rule from anon, authenticated;
grant select, insert, update, delete on desk.mail_rule to authenticated;
grant all on desk.mail_rule to service_role;
grant usage, select on all sequences in schema desk to authenticated, service_role;

revoke execute on function desk._mail_rule_clean(), desk._mail_is_staff(uuid, text), desk._mail_route(uuid, bigint, text, text, text), desk.mail_alias_check(),
  desk._mail_deliver(bigint, bigint, boolean) from public, anon, authenticated;
grant execute on function desk._mail_route(uuid, bigint, text, text, text), desk._mail_is_staff(uuid, text) to service_role;
revoke execute on function desk.mail_setup_standard(uuid), desk.report_mail_address(uuid, date, date) from public, anon;
grant execute on function desk.mail_setup_standard(uuid), desk.report_mail_address(uuid, date, date) to authenticated;

-- ------------------------------------------------------------ demo: the demo institution gets the standard addresses (no mail is sent)
create or replace function desk.demo_extend_f(p_org uuid, p_users jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare u_adm uuid := (p_users ->> 'admin')::uuid;
begin
  if exists (select 1 from desk.mail_alias where org_id = p_org and standard) then return; end if;
  perform desk._demo_as(u_adm);
  perform desk.mail_setup_standard(p_org);
  perform desk._demo_as(null);
  update desk.mail_settings set staff_domains = array['eternity-college.example.test'], staff_emails = '{}' where org_id = p_org;
end $$;
revoke all on function desk.demo_extend_f(uuid, jsonb) from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';
commit;
