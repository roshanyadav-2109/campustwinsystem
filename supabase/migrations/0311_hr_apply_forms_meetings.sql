-- Eternity HR 0311: our own job application forms, and video interview links.
--  1. Per opening, HR designs the form (built-in fields + questions, knockout rules), publishes it, shares a link / short link / QR /
--     embed; answers and files land with the application; source tag per link.
--  2. Interviews get a video link: Google Meet, Microsoft Teams (created by the app through the organisation's connected account;
--     tokens in Vault) or the HR's own link. Reschedule and cancel.
-- The public apply function, the status function, erase/purge and the key-in-use check are the LIVE definitions plus these additions.
begin;

-- ============================================================ 1. application forms
create or replace function hr._short_code() returns text
language plpgsql volatile set search_path = '' as $$
declare c text;
begin
  loop
    select string_agg(substr('abcdefghjkmnpqrstuvwxyz23456789', 1 + (get_byte(b, i) % 31), 1), '')
      into c from (select extensions.gen_random_bytes(8) as b) x, generate_series(0, 7) i;
    exit when not exists (select 1 from hr.apply_form where short_code = c);
  end loop;
  return c;
end $$;

create table if not exists hr.apply_form (
  org_id       uuid not null references core.organisation(id) on delete cascade,
  opening_id   bigint not null,
  status       text not null default 'draft' check (status in ('draft', 'published')),
  short_code   text not null unique default hr._short_code(),
  builtin      jsonb not null default '{}',
  intro        text check (intro is null or char_length(intro) <= 1500),
  published_at timestamptz,
  updated_at   timestamptz not null default now(),
  primary key (org_id, opening_id),
  foreign key (org_id, opening_id) references hr.opening (org_id, id) on delete cascade
);
create table if not exists hr.apply_question (
  id         bigint generated always as identity primary key,
  org_id     uuid not null,
  opening_id bigint not null,
  position   int not null default 0,
  label      text not null check (char_length(label) between 1 and 300),
  help       text check (help is null or char_length(help) <= 500),
  kind       text not null check (kind in ('short_text', 'long_text', 'number', 'date', 'single', 'multi', 'yes_no', 'file')),
  required   boolean not null default false,
  options    jsonb not null default '[]',
  on_fail    text not null default 'none' check (on_fail in ('none', 'flag', 'reject')),
  ok_values  text[] not null default '{}',
  min_num    numeric,
  max_num    numeric,
  foreign key (org_id, opening_id) references hr.opening (org_id, id) on delete cascade
);
create index if not exists apply_question_opening on hr.apply_question (org_id, opening_id, position);

create table if not exists hr.application_answer (
  id             bigint generated always as identity primary key,
  org_id         uuid not null,
  application_id bigint not null,
  question_id    bigint references hr.apply_question(id) on delete set null,
  label          text not null,
  kind           text not null,
  answer         text check (answer is null or char_length(answer) <= 3100),
  file_key       text,
  file_type      text,
  file_size      bigint,
  flagged        boolean not null default false,
  check (file_key is null or file_key like 'hr/' || org_id::text || '/recruit/%'),
  foreign key (org_id, application_id) references hr.application (org_id, id) on delete cascade
);
create index if not exists application_answer_app on hr.application_answer (org_id, application_id);
create index if not exists application_answer_file on hr.application_answer (file_key) where file_key is not null;

alter table hr.application add column if not exists source_tag text check (source_tag is null or source_tag ~ '^[a-z0-9_-]{1,30}$');
alter table hr.application add column if not exists screen_flag text check (screen_flag is null or char_length(screen_flag) <= 600);

alter table hr.apply_form enable row level security;
alter table hr.apply_question enable row level security;
alter table hr.application_answer enable row level security;
drop policy if exists apply_form_read on hr.apply_form;
create policy apply_form_read on hr.apply_form for select to authenticated using (hr.can_edit_records(org_id));
drop policy if exists apply_question_read on hr.apply_question;
create policy apply_question_read on hr.apply_question for select to authenticated using (hr.can_edit_records(org_id));
drop policy if exists application_answer_read on hr.application_answer;
create policy application_answer_read on hr.application_answer for select to authenticated
  using (hr.can_edit_records(org_id) or hr._panel_app(org_id, application_id));
revoke all on hr.apply_form, hr.apply_question, hr.application_answer from public, anon;
grant select on hr.apply_form, hr.apply_question, hr.application_answer to authenticated;
grant all on hr.apply_form, hr.apply_question, hr.application_answer to service_role;
select hr.attach_write_guard('hr.apply_form');
select hr.attach_write_guard('hr.apply_question');
select hr.attach_write_guard('hr.application_answer');
select hr.attach_audit('hr.apply_form');
select hr.attach_audit('hr.apply_question');
-- No audit trigger on application_answer on purpose: answers are candidate personal data and must vanish with the application (DPDP).

-- HR saves the whole form of an opening in one go. p_questions: [{id?, label, help, kind, required, options[], on_fail, ok_values[], min_num, max_num}]
create or replace function hr.save_form(p_opening bigint, p_builtin jsonb, p_intro text, p_questions jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  op hr.opening; q jsonb; v_ids bigint[] := '{}'; v_id bigint; v_pos int := 0; v_files int := 0; v_code text; k text; m text;
  v_kind text; v_opts jsonb; v_ok text[]; v_fail text; v_label text; x text;
begin
  select * into op from hr.opening where id = p_opening;
  if not found or not hr.can_edit_records(op.org_id) then raise exception 'You cannot change this form'; end if;
  p_questions := case when jsonb_typeof(p_questions) = 'array' then p_questions else '[]'::jsonb end;
  p_builtin := case when jsonb_typeof(p_builtin) = 'object' then p_builtin else '{}'::jsonb end;
  if jsonb_array_length(p_questions) > 40 then raise exception 'A form can have up to 40 questions'; end if;
  for k, m in select * from jsonb_each_text(p_builtin) loop
    if k not in ('phone', 'employer', 'experience', 'qualification', 'cover', 'resume') or m not in ('required', 'optional', 'hidden') then
      raise exception 'Unknown form field setting';
    end if;
  end loop;
  insert into hr.apply_form (org_id, opening_id, builtin, intro) values (op.org_id, op.id, p_builtin, nullif(btrim(p_intro), ''))
    on conflict (org_id, opening_id) do update set builtin = excluded.builtin, intro = excluded.intro, updated_at = now()
    returning short_code into v_code;

  for q in select * from jsonb_array_elements(p_questions) loop
    v_pos := v_pos + 1;
    v_label := btrim(coalesce(q ->> 'label', ''));
    v_kind := q ->> 'kind';
    if char_length(v_label) not between 1 and 300 then raise exception 'Every question needs a label (up to 300 characters)'; end if;
    if v_kind is null or v_kind not in ('short_text', 'long_text', 'number', 'date', 'single', 'multi', 'yes_no', 'file') then raise exception 'Unknown question type'; end if;
    v_opts := '[]'::jsonb;
    if v_kind in ('single', 'multi') then
      if jsonb_typeof(q -> 'options') <> 'array' then raise exception 'Give the choices for "%"', v_label; end if;
      select coalesce(jsonb_agg(distinct btrim(e)), '[]'::jsonb) into v_opts from jsonb_array_elements_text(q -> 'options') e where btrim(e) <> '';
      if jsonb_array_length(v_opts) not between 2 and 30 then raise exception 'Give 2 to 30 choices for "%"', v_label; end if;
      for x in select jsonb_array_elements_text(v_opts) loop
        if char_length(x) > 100 then raise exception 'A choice is too long'; end if;
      end loop;
    end if;
    if v_kind = 'file' then
      v_files := v_files + 1;
      if v_files > 3 then raise exception 'A form can ask for up to 3 file uploads (plus the resume)'; end if;
    end if;
    v_fail := coalesce(q ->> 'on_fail', 'none');
    if v_fail not in ('none', 'flag', 'reject') then raise exception 'Unknown rule'; end if;
    if v_fail <> 'none' and v_kind not in ('single', 'multi', 'yes_no', 'number') then raise exception 'Rules work only on choice, yes/no and number questions'; end if;
    v_ok := '{}';
    if v_kind in ('single', 'multi', 'yes_no') and jsonb_typeof(q -> 'ok_values') = 'array' then
      select coalesce(array_agg(distinct e), '{}') into v_ok from jsonb_array_elements_text(q -> 'ok_values') e;
      if exists (select 1 from unnest(v_ok) y where not (case when v_kind = 'yes_no' then y in ('Yes', 'No') else v_opts ? y end)) then
        raise exception 'An accepted answer for "%" is not one of its choices', v_label;
      end if;
    end if;
    if v_fail <> 'none' and v_kind in ('single', 'multi', 'yes_no') and cardinality(v_ok) = 0 then raise exception 'Say which answers are accepted for "%"', v_label; end if;
    if v_fail <> 'none' and v_kind = 'number' and nullif(q ->> 'min_num', '') is null and nullif(q ->> 'max_num', '') is null then
      raise exception 'Give a minimum or maximum for "%"', v_label;
    end if;
    v_id := nullif(q ->> 'id', '')::bigint;
    if v_id is not null and exists (select 1 from hr.apply_question where id = v_id and org_id = op.org_id and opening_id = op.id) then
      update hr.apply_question set position = v_pos, label = v_label, help = nullif(btrim(q ->> 'help'), ''), kind = v_kind,
             required = coalesce((q ->> 'required')::boolean, false), options = v_opts, on_fail = v_fail, ok_values = v_ok,
             min_num = nullif(q ->> 'min_num', '')::numeric, max_num = nullif(q ->> 'max_num', '')::numeric
       where id = v_id;
    else
      insert into hr.apply_question (org_id, opening_id, position, label, help, kind, required, options, on_fail, ok_values, min_num, max_num)
      values (op.org_id, op.id, v_pos, v_label, nullif(btrim(q ->> 'help'), ''), v_kind, coalesce((q ->> 'required')::boolean, false), v_opts, v_fail, v_ok,
              nullif(q ->> 'min_num', '')::numeric, nullif(q ->> 'max_num', '')::numeric)
      returning id into v_id;
    end if;
    v_ids := v_ids || v_id;
  end loop;
  delete from hr.apply_question where org_id = op.org_id and opening_id = op.id and id <> all (v_ids);
  return v_code;
end $$;

create or replace function hr.publish_form(p_opening bigint, p_publish boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare op hr.opening;
begin
  select * into op from hr.opening where id = p_opening;
  if not found or not hr.can_edit_records(op.org_id) then raise exception 'You cannot change this form'; end if;
  insert into hr.apply_form (org_id, opening_id) values (op.org_id, op.id) on conflict do nothing;
  update hr.apply_form set status = case when p_publish then 'published' else 'draft' end,
         published_at = case when p_publish then now() else published_at end, updated_at = now()
   where org_id = op.org_id and opening_id = op.id;
end $$;

-- What the public page shows: only the open, public posts of a live careers page; never the knockout rules.
create or replace function hr.public_form(p_sub text, p_opening bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := hr._careers_org(p_sub); f hr.apply_form;
begin
  if v_org is null then return null; end if;
  if not exists (select 1 from hr.opening o where o.org_id = v_org and o.id = p_opening and o.status = 'open' and o.is_public
                    and (o.closes_on is null or o.closes_on >= hr.today())) then return null; end if;
  select * into f from hr.apply_form where org_id = v_org and opening_id = p_opening and status = 'published';
  if not found then return jsonb_build_object('published', false); end if;
  return jsonb_build_object('published', true, 'intro', f.intro, 'builtin', f.builtin,
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'label', q.label, 'help', q.help, 'kind', q.kind,
        'required', q.required, 'options', q.options) order by q.position, q.id)
      from hr.apply_question q where q.org_id = v_org and q.opening_id = p_opening), '[]'::jsonb));
end $$;

-- Short link: /j/<code> on the product host resolves to the careers page of that opening.
create or replace function hr.public_short(p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare f hr.apply_form; v_sub text;
begin
  if p_code is null or p_code !~ '^[a-z0-9]{8}$' then return null; end if;
  select * into f from hr.apply_form where short_code = p_code;
  if not found then return null; end if;
  select s.sub_address into v_sub from hr.settings s where s.org_id = f.org_id and hr._careers_org(s.sub_address) = f.org_id;
  if v_sub is null then return null; end if;
  return jsonb_build_object('sub', v_sub, 'opening', f.opening_id);
end $$;

-- The public application (LIVE definition + answers, source tag, built-in field settings, knockout rules).
drop function if exists hr.public_apply(text, bigint, text, text, text, text, numeric, text, text, boolean, text, text, text, bigint, text);
create or replace function hr.public_apply(
  p_sub text, p_opening bigint, p_name text, p_email text, p_phone text, p_employer text, p_exp numeric, p_qual text, p_cover text,
  p_consent boolean, p_ip text, p_resume_key text, p_resume_type text, p_resume_size bigint, p_trap text default null,
  p_src text default null, p_answers jsonb default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid; v_hash text; op hr.opening; v_app bigint; v_ap bigint; v_consent text; v_email text := lower(btrim(coalesce(p_email, '')));
  f hr.apply_form; qs hr.apply_question; a jsonb; v jsonb; t text; n numeric; v_sel text[]; v_rows jsonb := '[]'::jsonb; v_fail boolean;
  v_flags text[] := '{}'; v_reject text; v_mode text; v_src text; v_fk text; v_fs bigint; v_ft text;
begin
  v_org := hr._careers_org(p_sub);
  if v_org is null then return jsonb_build_object('error', 'This careers page is not available.'); end if;
  v_hash := encode(extensions.digest(coalesce(nullif(p_ip, ''), 'unknown') || ':' || v_org::text || ':' || current_date::text, 'sha256'), 'hex');
  if (select count(*) from hr.apply_attempt a where a.org_id = v_org and a.ip_hash = v_hash and a.at > now() - interval '1 hour') >= 5
     or (select count(*) from hr.apply_attempt a where a.org_id = v_org and a.at > now() - interval '1 hour') >= 300 then
    return jsonb_build_object('error', 'Too many applications from here. Please try again later.');
  end if;
  insert into hr.apply_attempt (org_id, ip_hash) values (v_org, v_hash);
  if nullif(btrim(coalesce(p_trap, '')), '') is not null then
    return jsonb_build_object('ok', true, 'trap', true);
  end if;
  if p_consent is not true then return jsonb_build_object('error', 'Please tick the box to agree to how your details are kept.'); end if;
  select * into op from hr.opening o where o.org_id = v_org and o.id = p_opening and o.status = 'open' and o.is_public
     and (o.closes_on is null or o.closes_on >= hr.today());
  if not found then return jsonb_build_object('error', 'This post is no longer open.'); end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 150 then return jsonb_build_object('error', 'Please enter your name.'); end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 200 then return jsonb_build_object('error', 'The email address does not look right.'); end if;
  if char_length(coalesce(p_phone, '')) > 20 or char_length(coalesce(p_employer, '')) > 150 or char_length(coalesce(p_qual, '')) > 200
     or char_length(coalesce(p_cover, '')) > 2000 or (p_exp is not null and (p_exp < 0 or p_exp > 60)) then
    return jsonb_build_object('error', 'One of the answers is too long or out of range.');
  end if;
  if p_resume_key is not null and (p_resume_key not like 'hr/' || v_org::text || '/recruit/%' or p_resume_key ~ '\.\.'
                                   or coalesce(p_resume_size, 0) <= 0 or p_resume_size > 3145728) then
    return jsonb_build_object('error', 'The resume could not be accepted.');
  end if;

  -- the opening's own form, if published
  select * into f from hr.apply_form where org_id = v_org and opening_id = op.id and status = 'published';
  if found then
    v_mode := coalesce(f.builtin ->> 'phone', 'optional');
    if v_mode = 'hidden' then p_phone := null; elsif v_mode = 'required' and nullif(btrim(coalesce(p_phone, '')), '') is null then return jsonb_build_object('error', 'Please enter your phone number.'); end if;
    v_mode := coalesce(f.builtin ->> 'employer', 'optional');
    if v_mode = 'hidden' then p_employer := null; elsif v_mode = 'required' and nullif(btrim(coalesce(p_employer, '')), '') is null then return jsonb_build_object('error', 'Please enter your present employer.'); end if;
    v_mode := coalesce(f.builtin ->> 'experience', 'optional');
    if v_mode = 'hidden' then p_exp := null; elsif v_mode = 'required' and p_exp is null then return jsonb_build_object('error', 'Please enter your years of experience.'); end if;
    v_mode := coalesce(f.builtin ->> 'qualification', 'optional');
    if v_mode = 'hidden' then p_qual := null; elsif v_mode = 'required' and nullif(btrim(coalesce(p_qual, '')), '') is null then return jsonb_build_object('error', 'Please enter your qualification.'); end if;
    v_mode := coalesce(f.builtin ->> 'cover', 'optional');
    if v_mode = 'hidden' then p_cover := null; elsif v_mode = 'required' and nullif(btrim(coalesce(p_cover, '')), '') is null then return jsonb_build_object('error', 'Please write a few words about yourself.'); end if;
    v_mode := coalesce(f.builtin ->> 'resume', 'optional');
    if v_mode = 'hidden' and p_resume_key is not null then return jsonb_build_object('error', 'This form does not take a resume.'); end if;
    if v_mode = 'required' and p_resume_key is null then return jsonb_build_object('error', 'Please upload your resume.'); end if;

    for qs in select * from hr.apply_question q where q.org_id = v_org and q.opening_id = op.id order by q.position, q.id loop
      a := (select x from jsonb_array_elements(case when jsonb_typeof(p_answers) = 'array' then p_answers else '[]'::jsonb end) x where x ->> 'q' = qs.id::text limit 1);
      v := a -> 'v'; t := null; v_sel := null; v_fk := null; v_fs := null; v_ft := null; v_fail := false;
      if qs.kind = 'file' then
        v_fk := nullif(a ->> 'fk', '');
        if v_fk is not null then
          v_fs := nullif(a ->> 'fs', '')::bigint; v_ft := a ->> 'ft';
          if v_fk not like 'hr/' || v_org::text || '/recruit/%' or v_fk ~ '\.\.' or coalesce(v_fs, 0) <= 0 or v_fs > 5242880
             or v_ft is null or v_ft not in ('application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/jpeg', 'image/png') then
            return jsonb_build_object('error', 'The file for "' || qs.label || '" could not be accepted.');
          end if;
        end if;
      elsif qs.kind = 'multi' then
        if jsonb_typeof(v) = 'array' then
          select array_agg(btrim(e) order by ord) into v_sel from jsonb_array_elements_text(v) with ordinality as w(e, ord) where btrim(e) <> '';
        end if;
        if v_sel is not null then
          if exists (select 1 from unnest(v_sel) y where not (qs.options ? y)) then return jsonb_build_object('error', 'Please choose from the listed answers for "' || qs.label || '".'); end if;
          t := array_to_string(v_sel, '; ');
        end if;
      elsif jsonb_typeof(v) in ('string', 'number', 'boolean') then
        t := nullif(btrim(v #>> '{}'), '');
      end if;

      if t is null and v_fk is null then
        if qs.required then return jsonb_build_object('error', 'Please answer: ' || qs.label); end if;
        continue;
      end if;
      if t is not null then
        if qs.kind = 'short_text' and char_length(t) > 300 then return jsonb_build_object('error', 'The answer to "' || qs.label || '" is too long.'); end if;
        if qs.kind = 'long_text' and char_length(t) > 3000 then return jsonb_build_object('error', 'The answer to "' || qs.label || '" is too long.'); end if;
        if qs.kind = 'number' then
          if t !~ '^-?\d{1,12}(\.\d{1,4})?$' then return jsonb_build_object('error', 'Please enter a number for "' || qs.label || '".'); end if;
          n := t::numeric;
          v_fail := (qs.min_num is not null and n < qs.min_num) or (qs.max_num is not null and n > qs.max_num);
        elsif qs.kind = 'date' then
          if t !~ '^\d{4}-\d{2}-\d{2}$' then return jsonb_build_object('error', 'Please enter a date for "' || qs.label || '".'); end if;
          begin
            if t::date < date '1900-01-01' or t::date > date '2100-12-31' then raise exception 'range'; end if;
          exception when others then return jsonb_build_object('error', 'Please enter a real date for "' || qs.label || '".');
          end;
        elsif qs.kind = 'single' then
          if not (qs.options ? t) then return jsonb_build_object('error', 'Please choose from the listed answers for "' || qs.label || '".'); end if;
          v_fail := cardinality(qs.ok_values) > 0 and not (t = any (qs.ok_values));
        elsif qs.kind = 'yes_no' then
          if t not in ('Yes', 'No') then return jsonb_build_object('error', 'Please answer Yes or No for "' || qs.label || '".'); end if;
          v_fail := cardinality(qs.ok_values) > 0 and not (t = any (qs.ok_values));
        elsif qs.kind = 'multi' then
          v_fail := cardinality(qs.ok_values) > 0 and not (v_sel && qs.ok_values);
        end if;
      end if;
      if v_fail and qs.on_fail = 'reject' then v_reject := coalesce(v_reject, left(qs.label, 150)); end if;
      if v_fail and qs.on_fail in ('flag', 'reject') then v_flags := v_flags || left(qs.label, 100); end if;
      v_rows := v_rows || jsonb_build_object('q', qs.id, 'label', qs.label, 'kind', qs.kind, 'answer', case when qs.kind = 'file' then null else t end,
        'fk', v_fk, 'ft', v_ft, 'fs', v_fs, 'flag', v_fail and qs.on_fail <> 'none');
    end loop;
  elsif p_answers is not null and jsonb_typeof(p_answers) = 'array' and jsonb_array_length(p_answers) > 0 then
    return jsonb_build_object('error', 'This form has changed. Please reload the page and try again.');
  end if;
  v_src := nullif(lower(left(regexp_replace(coalesce(p_src, ''), '[^a-zA-Z0-9_-]', '', 'g'), 30)), '');

  select consent_text into v_consent from hr.recruit_settings where org_id = v_org;
  v_consent := coalesce(v_consent, hr._default_consent());
  select id into v_ap from hr.applicant where org_id = v_org and lower(email) = v_email;
  if v_ap is null then
    insert into hr.applicant (org_id, full_name, email, phone, current_employer, experience_years, qualification, source, consent_at, consent_text)
    values (v_org, btrim(p_name), v_email, nullif(btrim(p_phone), ''), nullif(btrim(p_employer), ''), p_exp, nullif(btrim(p_qual), ''), 'careers', now(), left(v_consent, 1500))
    returning id into v_ap;
  end if;
  begin
    insert into hr.application (org_id, opening_id, applicant_id, cover_note, resume_key, resume_type, resume_size, source_tag, screen_flag)
    values (v_org, op.id, v_ap, nullif(btrim(p_cover), ''), p_resume_key, p_resume_type, p_resume_size, v_src,
            case when cardinality(v_flags) > 0 then left(array_to_string(v_flags, '; '), 600) end)
    returning id into v_app;
  exception when unique_violation then
    return jsonb_build_object('ok', true);
  end;
  insert into hr.application_answer (org_id, application_id, question_id, label, kind, answer, file_key, file_type, file_size, flagged)
  select v_org, v_app, (r ->> 'q')::bigint, r ->> 'label', r ->> 'kind', r ->> 'answer', r ->> 'fk', r ->> 'ft', nullif(r ->> 'fs', '')::bigint, coalesce((r ->> 'flag')::boolean, false)
    from jsonb_array_elements(v_rows) r where r ->> 'answer' is not null or r ->> 'fk' is not null;
  if v_reject is not null then
    update hr.application set stage = 'rejected', stage_changed_at = now(), reject_reason = 'Did not meet a requirement: ' || v_reject where id = v_app;
  end if;
  return jsonb_build_object('ok', true, 'application_id', v_app, 'org_id', v_org);
end $$;
revoke all on function hr.public_apply(text, bigint, text, text, text, text, numeric, text, text, boolean, text, text, text, bigint, text, text, jsonb) from public, anon, authenticated;
grant execute on function hr.public_apply(text, bigint, text, text, text, text, numeric, text, text, boolean, text, text, text, bigint, text, text, jsonb) to service_role;

-- A fresh application whose files could not be stored is taken back (answers go with it by cascade).
create or replace function hr.public_apply_abort(p_application bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare a hr.application;
begin
  select * into a from hr.application x where x.id = p_application and x.created_at > now() - interval '10 minutes'
     and (x.resume_key is not null or exists (select 1 from hr.application_answer w where w.application_id = x.id and w.file_key is not null));
  if not found then return; end if;
  delete from hr.application where id = a.id;
  delete from hr.applicant ap where ap.id = a.applicant_id and not exists (select 1 from hr.application x where x.applicant_id = ap.id);
end $$;

-- Files of answers count as in use, and are queued for deletion on erase and on retention purge.
create or replace function hr._key_in_use(p_org uuid, p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from hr.employee x where x.org_id = p_org and x.photo_key = p_key)
      or exists (select 1 from hr.document x where x.org_id = p_org and x.storage_key = p_key)
      or exists (select 1 from hr.application x where x.org_id = p_org and x.resume_key = p_key)
      or exists (select 1 from hr.application_answer x where x.org_id = p_org and x.file_key = p_key)
      or exists (select 1 from hr.promotion_evidence x where x.org_id = p_org and x.storage_key = p_key)
      or exists (select 1 from hr.training x where x.org_id = p_org and x.certificate_key = p_key)
      or exists (select 1 from hr.challan x where x.org_id = p_org and x.receipt_key = p_key)
      or exists (select 1 from hr.claim_line x where x.org_id = p_org and x.receipt_key = p_key)
      or exists (select 1 from hr.tax_decl_item x where x.org_id = p_org and x.proof_key = p_key)
$$;

create or replace function hr.erase_applicant(p_applicant bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare ap hr.applicant; v_keys text[];
begin
  select * into ap from hr.applicant where id = p_applicant for update;
  if not found or not hr.can_edit_records(ap.org_id) then raise exception 'You cannot erase this candidate'; end if;
  select array_agg(k) filter (where k is not null) into v_keys from (
    select resume_key as k from hr.application where applicant_id = ap.id
    union all select w.file_key from hr.application_answer w join hr.application a on a.org_id = w.org_id and a.id = w.application_id where a.applicant_id = ap.id) z;
  perform hr._queue_files(ap.org_id, v_keys);
  perform set_config('hr.quiet', 'on', true);
  delete from hr.applicant where id = ap.id;
  perform set_config('hr.quiet', 'off', true);
  perform hr.log_event(ap.org_id, 'change', 'erased', 'candidate', p_applicant::text, 'Candidate erased on request');
end $$;

create or replace function hr._purge_org(p_org uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_months int; v_cut timestamptz; v_keys text[]; v_ids bigint[]; v_aps bigint[]; n int := 0; m int;
begin
  select coalesce((select retention_months from hr.recruit_settings where org_id = p_org), 12) into v_months;
  v_cut := now() - make_interval(months => v_months);
  select array_agg(a.id), array_agg(a.resume_key) filter (where a.resume_key is not null), array_agg(distinct a.applicant_id)
    into v_ids, v_keys, v_aps
    from hr.application a join hr.opening o on o.org_id = a.org_id and o.id = a.opening_id
   where a.org_id = p_org
     and ((a.stage in ('rejected', 'withdrawn') and a.stage_changed_at < v_cut)
          or (a.stage in ('applied', 'screening', 'shortlisted', 'interview') and o.status = 'closed' and o.closed_at < v_cut));
  if v_ids is not null then
    v_keys := coalesce(v_keys, '{}') || coalesce((select array_agg(w.file_key) from hr.application_answer w where w.org_id = p_org and w.application_id = any (v_ids) and w.file_key is not null), '{}');
    perform hr._queue_files(p_org, v_keys);
    perform set_config('hr.quiet', 'on', true);
    delete from hr.application where id = any (v_ids);
    get diagnostics n = row_count;
  end if;
  perform set_config('hr.quiet', 'on', true);
  delete from hr.applicant ap where ap.org_id = p_org
    and (ap.id = any (coalesce(v_aps, '{}')) or ap.created_at < v_cut)
    and not exists (select 1 from hr.application x where x.applicant_id = ap.id);
  get diagnostics m = row_count;
  perform set_config('hr.quiet', 'off', true);
  if n + m > 0 then
    perform hr.log_event(p_org, 'change', 'purged', 'candidate', null, 'Candidate data past retention', null,
                         jsonb_build_object('applications', n, 'applicants', m, 'retention_months', v_months));
  end if;
  return n + m;
end $$;

-- ============================================================ 2. video interview links
create table if not exists hr.meeting_conn (
  org_id       uuid not null references core.organisation(id) on delete cascade,
  provider     text not null check (provider in ('google', 'microsoft')),
  secret_id    uuid,
  account      text check (account is null or char_length(account) <= 200),
  connected_by uuid default auth.uid(),
  connected_at timestamptz not null default now(),
  primary key (org_id, provider)
);
alter table hr.meeting_conn enable row level security;
drop policy if exists meeting_conn_read on hr.meeting_conn;
create policy meeting_conn_read on hr.meeting_conn for select to authenticated using (hr.can_edit_records(org_id));
revoke all on hr.meeting_conn from public, anon;
grant select (org_id, provider, account, connected_at) on hr.meeting_conn to authenticated;
grant all on hr.meeting_conn to service_role;
select hr.attach_write_guard('hr.meeting_conn');
select hr.attach_audit('hr.meeting_conn');

alter table hr.interview add column if not exists meet_provider text check (meet_provider is null or meet_provider in ('google', 'teams', 'own'));
alter table hr.interview add column if not exists meet_url text check (meet_url is null or (char_length(meet_url) <= 600 and meet_url ~ '^https://[^\s]+$'));
alter table hr.interview add column if not exists meet_event_id text check (meet_event_id is null or char_length(meet_event_id) <= 300);
alter table hr.interview add column if not exists meet_error text check (meet_error is null or char_length(meet_error) <= 300);
alter table hr.interview add column if not exists invite_people boolean not null default false;

create or replace function hr.meeting_connect(p_org uuid, p_provider text, p_account text, p_secret text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not hr._dir_admin(p_org) then raise exception 'Only the owner or HR Head can connect a calendar.' using errcode = '42501'; end if;
  if p_provider not in ('google', 'microsoft') or coalesce(p_secret, '') = '' then raise exception 'Bad connection details.'; end if;
  select secret_id into v_id from hr.meeting_conn where org_id = p_org and provider = p_provider;
  if v_id is null then
    v_id := vault.create_secret(p_secret, 'hrmeet:' || p_org || ':' || p_provider || ':' || gen_random_uuid(), 'Eternity HR interview calendar token');
  else
    perform vault.update_secret(v_id, p_secret);
  end if;
  insert into hr.meeting_conn (org_id, provider, secret_id, account) values (p_org, p_provider, v_id, left(p_account, 200))
    on conflict (org_id, provider) do update set secret_id = excluded.secret_id, account = excluded.account, connected_by = auth.uid(), connected_at = now();
  perform hr.log_event(p_org, 'change', 'connected', 'meeting_calendar', p_provider, 'Interview calendar connected (' || p_provider || ')');
end $$;

-- The token is read only by the server (service role), after it has checked the person may schedule interviews.
create or replace function hr._meeting_secret(p_org uuid, p_provider text) returns text
language sql stable security definer set search_path = '' as $$
  select ds.decrypted_secret from hr.meeting_conn c
    join vault.decrypted_secrets ds on ds.id = c.secret_id and ds.name like 'hrmeet:' || p_org || ':' || p_provider || ':%'
   where c.org_id = p_org and c.provider = p_provider
$$;
revoke all on function hr._meeting_secret(uuid, text) from public, anon, authenticated;
grant execute on function hr._meeting_secret(uuid, text) to service_role;

create or replace function hr.meeting_disconnect(p_org uuid, p_provider text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not hr._dir_admin(p_org) then raise exception 'Not allowed.' using errcode = '42501'; end if;
  select secret_id into v_id from hr.meeting_conn where org_id = p_org and provider = p_provider;
  delete from hr.meeting_conn where org_id = p_org and provider = p_provider;
  if v_id is not null then delete from vault.secrets where id = v_id and name like 'hrmeet:' || p_org || ':%'; end if;
  perform hr.log_event(p_org, 'change', 'disconnected', 'meeting_calendar', p_provider, 'Interview calendar disconnected');
end $$;

-- LIVE schedule_interview + the video link choice (google | teams | own).
drop function if exists hr.schedule_interview(bigint, text, text, timestamptz, integer, text, text, bigint[]);
create or replace function hr.schedule_interview(
  p_app bigint, p_kind text, p_round text, p_at timestamptz, p_minutes integer, p_mode text, p_venue text, p_panel bigint[],
  p_meet text default null, p_url text default null, p_invite boolean default false
) returns bigint
language plpgsql security definer set search_path = '' as $$
declare a hr.application; v_id bigint; e bigint; v_mode text := coalesce(nullif(p_mode, ''), 'in_person'); v_url text := nullif(btrim(coalesce(p_url, '')), '');
begin
  select * into a from hr.application where id = p_app for update;
  if not found or not hr.can_edit_records(a.org_id) then raise exception 'You cannot schedule interviews here'; end if;
  if a.stage in ('rejected', 'withdrawn', 'hired') then raise exception 'This candidate is no longer in the process'; end if;
  if p_at is null then raise exception 'Choose the date and time'; end if;
  if p_panel is null or cardinality(p_panel) = 0 then raise exception 'Choose at least one panel member'; end if;
  if nullif(p_meet, '') is not null then
    if p_meet not in ('google', 'teams', 'own') then raise exception 'Unknown video option'; end if;
    v_mode := 'online';
    if p_meet = 'own' and (v_url is null or (v_url !~ '^https://[^\s]+$' or char_length(v_url) > 600)) then raise exception 'Paste the full meeting link (it must start with https://)'; end if;
    if p_meet <> 'own' then
      v_url := null;
      if not exists (select 1 from hr.meeting_conn c where c.org_id = a.org_id and c.provider = case when p_meet = 'google' then 'google' else 'microsoft' end) then
        raise exception 'Connect the calendar first (Settings, Interview calendar)';
      end if;
    end if;
  end if;
  insert into hr.interview (org_id, application_id, kind, round_name, scheduled_at, duration_min, mode, venue, meet_provider, meet_url, invite_people)
  values (a.org_id, a.id, coalesce(nullif(p_kind, ''), 'interview'), nullif(btrim(p_round), ''), p_at, coalesce(p_minutes, 30),
          v_mode, nullif(btrim(p_venue), ''), nullif(p_meet, ''), v_url, coalesce(p_invite, false) and coalesce(p_meet, '') in ('google', 'teams'))
  returning id into v_id;
  foreach e in array (select array_agg(distinct x) from unnest(p_panel) x) loop
    if not exists (select 1 from hr.employee em where em.org_id = a.org_id and em.id = e and em.status <> 'left') then
      raise exception 'A panel member is not an active employee here';
    end if;
    insert into hr.interview_panel (org_id, interview_id, employee_id) values (a.org_id, v_id, e);
  end loop;
  if a.stage in ('applied', 'screening', 'shortlisted') then
    update hr.application set stage = 'interview', stage_changed_at = now() where id = a.id;
  end if;
  return v_id;
end $$;

-- What the server needs to make or change the calendar event.
create or replace function hr.interview_invite_info(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare i hr.interview; ap hr.applicant; v_title text;
begin
  select * into i from hr.interview where id = p_id;
  if not found or not hr.can_edit_records(i.org_id) then raise exception 'You cannot do this' using errcode = '42501'; end if;
  select p.* into ap from hr.applicant p join hr.application a on a.applicant_id = p.id and a.org_id = p.org_id where a.id = i.application_id and a.org_id = i.org_id;
  select op.title into v_title from hr.opening op join hr.application a on a.opening_id = op.id and a.org_id = op.org_id where a.id = i.application_id and a.org_id = i.org_id;
  return jsonb_build_object('org_id', i.org_id, 'provider', i.meet_provider, 'event_id', i.meet_event_id, 'when', i.scheduled_at, 'minutes', i.duration_min,
    'status', i.status, 'invite', i.invite_people, 'round', i.round_name, 'kind', i.kind, 'post', v_title, 'candidate', ap.full_name, 'candidate_email', ap.email,
    'panel_emails', coalesce((select jsonb_agg(distinct lower(e.email)) from hr.interview_panel ip join hr.employee e on e.org_id = ip.org_id and e.id = ip.employee_id
                               where ip.interview_id = i.id and e.email is not null), '[]'::jsonb));
end $$;

create or replace function hr.interview_set_meeting(p_id bigint, p_url text, p_event_id text, p_error text) returns void
language plpgsql security definer set search_path = '' as $$
declare i hr.interview;
begin
  select * into i from hr.interview where id = p_id;
  if not found or not hr.can_edit_records(i.org_id) then raise exception 'You cannot do this' using errcode = '42501'; end if;
  if p_url is not null and (p_url !~ '^https://[^\s]+$' or char_length(p_url) > 600) then raise exception 'The meeting link looks wrong'; end if;
  update hr.interview set meet_url = coalesce(p_url, meet_url), meet_event_id = coalesce(left(p_event_id, 300), meet_event_id), meet_error = left(p_error, 300) where id = p_id;
end $$;

create or replace function hr.reschedule_interview(p_id bigint, p_at timestamptz, p_minutes integer default null) returns void
language plpgsql security definer set search_path = '' as $$
declare i hr.interview;
begin
  select * into i from hr.interview where id = p_id for update;
  if not found or not hr.can_edit_records(i.org_id) then raise exception 'You cannot change this interview'; end if;
  if i.status <> 'scheduled' then raise exception 'Only a scheduled interview can be moved'; end if;
  if p_at is null then raise exception 'Choose the date and time'; end if;
  if p_minutes is not null and p_minutes not between 5 and 600 then raise exception 'Choose 5 to 600 minutes'; end if;
  update hr.interview set scheduled_at = p_at, duration_min = coalesce(p_minutes, duration_min) where id = p_id;
end $$;

-- Status page: the candidate also sees the interviews coming up, with the video link (LIVE definition + 'interviews').
create or replace function hr.public_status(p_sub text, p_email text, p_ref text, p_ip text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := hr._sub_org(p_sub); v_hash text; r record; v_label text; v_iv jsonb;
begin
  if v_org is null then return jsonb_build_object('found', false); end if;
  delete from hr.status_attempt where at < now() - interval '2 days' and org_id = v_org;
  v_hash := encode(extensions.digest(coalesce(nullif(p_ip, ''), 'unknown') || ':' || v_org::text || ':' || current_date::text, 'sha256'), 'hex');
  if (select count(*) from hr.status_attempt a where a.org_id = v_org and a.ip_hash = v_hash and a.at > now() - interval '1 hour') >= 10
     or (select count(*) from hr.status_attempt a where a.org_id = v_org and a.at > now() - interval '1 hour') >= 600 then
    return jsonb_build_object('found', false, 'limited', true);
  end if;
  insert into hr.status_attempt (org_id, ip_hash) values (v_org, v_hash);
  if p_ref is null or char_length(p_ref) > 20 or p_email is null or char_length(p_email) > 220 then return jsonb_build_object('found', false); end if;
  select a.id as app_id, a.stage, a.created_at, a.stage_changed_at, op.title into r
    from hr.application a join hr.applicant ap on ap.id = a.applicant_id and ap.org_id = a.org_id
    join hr.opening op on op.id = a.opening_id and op.org_id = a.org_id
   where a.org_id = v_org and a.status_ref = upper(btrim(p_ref)) and lower(ap.email) = lower(btrim(p_email));
  if not found then return jsonb_build_object('found', false); end if;
  v_label := case r.stage
    when 'applied' then 'Received' when 'screening' then 'Under review' when 'shortlisted' then 'Under review' when 'interview' then 'Interview stage'
    when 'selected' then 'Selected. The organisation will contact you.' when 'offered' then 'Selected. The organisation will contact you.'
    when 'hired' then 'Joined' when 'rejected' then 'Not taken forward this time' when 'withdrawn' then 'Withdrawn' else 'Received' end;
  select coalesce(jsonb_agg(jsonb_build_object('when', i.scheduled_at, 'minutes', i.duration_min, 'mode', i.mode, 'round', i.round_name, 'link', i.meet_url,
           'venue', case when i.mode = 'in_person' then i.venue end) order by i.scheduled_at), '[]'::jsonb) into v_iv
    from hr.interview i where i.org_id = v_org and i.application_id = r.app_id and i.status = 'scheduled' and i.scheduled_at > now() - interval '1 day'
     and r.stage in ('interview', 'selected');
  return jsonb_build_object('found', true, 'post', r.title, 'applied_on', (r.created_at at time zone 'Asia/Kolkata')::date,
                            'status', v_label, 'updated_on', (r.stage_changed_at at time zone 'Asia/Kolkata')::date, 'interviews', v_iv);
end $$;

-- grants for the new functions
revoke all on function hr.save_form(bigint, jsonb, text, jsonb), hr.publish_form(bigint, boolean), hr.meeting_connect(uuid, text, text, text),
  hr.meeting_disconnect(uuid, text), hr.schedule_interview(bigint, text, text, timestamptz, integer, text, text, bigint[], text, text, boolean),
  hr.interview_invite_info(bigint), hr.interview_set_meeting(bigint, text, text, text), hr.reschedule_interview(bigint, timestamptz, integer) from public, anon;
grant execute on function hr.save_form(bigint, jsonb, text, jsonb), hr.publish_form(bigint, boolean), hr.meeting_connect(uuid, text, text, text),
  hr.meeting_disconnect(uuid, text), hr.schedule_interview(bigint, text, text, timestamptz, integer, text, text, bigint[], text, text, boolean),
  hr.interview_invite_info(bigint), hr.interview_set_meeting(bigint, text, text, text), hr.reschedule_interview(bigint, timestamptz, integer) to authenticated;
revoke all on function hr.public_form(text, bigint), hr.public_short(text), hr.public_apply_abort(bigint), hr._short_code() from public, anon, authenticated;
grant execute on function hr.public_form(text, bigint), hr.public_short(text), hr.public_apply_abort(bigint) to service_role;

commit;
notify pgrst, 'reload schema';
