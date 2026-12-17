-- Eternity Admissions (1059): make your own report. Pick what to count (enquiries, applications, offers, admissions, fee payments), the
-- columns, filters (is, is not, is one of, more than, less than, contains, filled, empty) and dates, optionally "count by" one column (or
-- add up / average a number column), and a chart (bars or a line, one colour). Save it for yourself or share it with the office; download
-- CSV; and have it emailed daily, weekly or monthly to office people through the institution's email connector (1049).
-- Safety: every column and dataset is from the fixed lists below (no SQL from the screen; values are quoted), at most 5,000 rows, and only
-- people who see every enquiry (heads and unscoped viewers / counsellors: adm.orgs_seeing_all) can run reports.
-- Needs 1049, 1058. Idempotent. Self-test: scripts/test-1059.sql.
begin;

create table if not exists adm.report (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  owner_id     uuid not null,
  name         text not null check (char_length(btrim(name)) between 2 and 80),
  spec         jsonb not null check (jsonb_typeof(spec) = 'object' and pg_column_size(spec) <= 8000),
  chart        text not null default 'table' check (chart in ('table', 'bar', 'line')),
  shared       boolean not null default false,
  schedule     text not null default 'none' check (schedule in ('none', 'daily', 'weekly', 'monthly')),
  send_to      text[] not null default '{}' check (cardinality(send_to) <= 20),
  last_sent_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists adm_report_org on adm.report (org_id, owner_id);
create index if not exists adm_report_due on adm.report (schedule) where schedule <> 'none';
select adm.audit_attach('adm.report'), adm.attach_write_guard('adm.report');

-- The columns of each dataset: key -> {sql, type (t text | n number | d date), label}. The date column used for "from / to" is 'date'.
create or replace function adm._rb_cols(p_ds text) returns jsonb language sql immutable as $$
  select case p_ds
  when 'enquiries' then $j${
    "lead_no":{"sql":"l.lead_no","type":"t","label":"Enquiry number"}, "name":{"sql":"l.full_name","type":"t","label":"Name"},
    "phone":{"sql":"l.phone","type":"t","label":"Mobile"}, "email":{"sql":"l.email","type":"t","label":"Email"},
    "city":{"sql":"l.city","type":"t","label":"City"}, "state":{"sql":"l.state","type":"t","label":"State"},
    "programme":{"sql":"p.name","type":"t","label":"Programme"}, "source":{"sql":"s.name","type":"t","label":"Source"},
    "stage":{"sql":"l.stage","type":"t","label":"Stage"}, "temperature":{"sql":"l.temperature","type":"t","label":"Hot / warm / cold"},
    "score":{"sql":"l.score","type":"n","label":"Score"}, "counsellor":{"sql":"(select coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email) from auth.users u where u.id = l.owner_id)","type":"t","label":"Counsellor"},
    "ad_source":{"sql":"l.utm ->> 'utm_source'","type":"t","label":"Ad: source"}, "ad_campaign":{"sql":"l.utm ->> 'utm_campaign'","type":"t","label":"Ad: campaign"},
    "partner":{"sql":"(select coalesce(x.firm, x.name) from adm.partner x where x.id = l.partner_id)","type":"t","label":"Partner"},
    "lost_reason":{"sql":"l.lost_reason","type":"t","label":"Lost reason"}, "calls":{"sql":"l.attempts","type":"n","label":"Calls"},
    "date":{"sql":"(l.created_at at time zone 'Asia/Kolkata')::date","type":"d","label":"Came in on"},
    "month":{"sql":"to_char(l.created_at at time zone 'Asia/Kolkata', 'YYYY-MM')","type":"t","label":"Month came in"}}$j$::jsonb
  when 'applications' then $j${
    "app_no":{"sql":"a.app_no","type":"t","label":"Application number"}, "name":{"sql":"a.full_name","type":"t","label":"Name"},
    "programme":{"sql":"p.name","type":"t","label":"First choice"}, "category":{"sql":"a.category","type":"t","label":"Category"},
    "gender":{"sql":"a.gender","type":"t","label":"Gender"}, "status":{"sql":"a.status","type":"t","label":"Status"},
    "fee_status":{"sql":"a.fee_status","type":"t","label":"Application fee"}, "marks":{"sql":"a.last_exam_pct","type":"n","label":"Marks %"},
    "home_state":{"sql":"a.domicile_state","type":"t","label":"Home state"}, "docs_ok":{"sql":"case when a.docs_ok then 'yes' else 'no' end","type":"t","label":"Documents approved"},
    "date":{"sql":"(coalesce(a.submitted_at, a.created_at) at time zone 'Asia/Kolkata')::date","type":"d","label":"Sent on"},
    "month":{"sql":"to_char(coalesce(a.submitted_at, a.created_at) at time zone 'Asia/Kolkata', 'YYYY-MM')","type":"t","label":"Month sent"}}$j$::jsonb
  when 'offers' then $j${
    "offer_no":{"sql":"o.offer_no","type":"t","label":"Offer number"}, "name":{"sql":"a.full_name","type":"t","label":"Name"},
    "programme":{"sql":"p.name","type":"t","label":"Programme"}, "quota":{"sql":"o.quota","type":"t","label":"Quota"},
    "seat_category":{"sql":"o.seat_category","type":"t","label":"Seat category"}, "status":{"sql":"o.status","type":"t","label":"Status"},
    "seat_fee":{"sql":"o.accept_fee","type":"n","label":"Seat fee"}, "concession":{"sql":"o.concession","type":"n","label":"Concession"},
    "scholarship":{"sql":"o.scholarship","type":"t","label":"Scholarship"},
    "date":{"sql":"(o.created_at at time zone 'Asia/Kolkata')::date","type":"d","label":"Offered on"},
    "month":{"sql":"to_char(o.created_at at time zone 'Asia/Kolkata', 'YYYY-MM')","type":"t","label":"Month offered"}}$j$::jsonb
  when 'admits' then $j${
    "app_no":{"sql":"a.app_no","type":"t","label":"Application number"}, "name":{"sql":"a.full_name","type":"t","label":"Name"},
    "programme":{"sql":"p.name","type":"t","label":"Programme"}, "category":{"sql":"a.category","type":"t","label":"Category"},
    "gender":{"sql":"a.gender","type":"t","label":"Gender"}, "marks":{"sql":"a.last_exam_pct","type":"n","label":"Marks %"},
    "source":{"sql":"(select s.name from adm.lead l join adm.source s on s.id = l.source_id where l.id = a.lead_id)","type":"t","label":"Source"},
    "date":{"sql":"(a.admitted_at at time zone 'Asia/Kolkata')::date","type":"d","label":"Admitted on"},
    "month":{"sql":"to_char(a.admitted_at at time zone 'Asia/Kolkata', 'YYYY-MM')","type":"t","label":"Month admitted"}}$j$::jsonb
  when 'payments' then $j${
    "app_no":{"sql":"a.app_no","type":"t","label":"Application number"}, "name":{"sql":"a.full_name","type":"t","label":"Name"},
    "programme":{"sql":"p.name","type":"t","label":"Programme"}, "purpose":{"sql":"pm.purpose","type":"t","label":"For"},
    "how":{"sql":"pm.how","type":"t","label":"How paid"}, "status":{"sql":"pm.status","type":"t","label":"Status"},
    "amount":{"sql":"pm.amount","type":"n","label":"Amount"}, "receipt":{"sql":"pm.receipt_no","type":"t","label":"Receipt"},
    "date":{"sql":"coalesce(pm.paid_on, (pm.created_at at time zone 'Asia/Kolkata')::date)","type":"d","label":"Paid on"},
    "month":{"sql":"to_char(coalesce(pm.paid_on, (pm.created_at at time zone 'Asia/Kolkata')::date), 'YYYY-MM')","type":"t","label":"Month paid"}}$j$::jsonb
  end
$$;

create or replace function adm._rb_from(p_ds text) returns text language sql immutable as $$
  select case p_ds
    when 'enquiries' then 'adm.lead l left join adm.programme p on p.id = l.programme_id left join adm.source s on s.id = l.source_id where l.org_id = $1 and l.merged_into is null and l.cycle_id = adm._current_cycle($1)'
    when 'applications' then 'adm.application a left join adm.programme p on p.id = a.programme1_id where a.org_id = $1 and a.status <> ''draft'' and a.cycle_id = adm._current_cycle($1)'
    when 'offers' then 'adm.offer o join adm.application a on a.id = o.application_id left join adm.programme p on p.id = o.programme_id where o.org_id = $1 and o.cycle_id = adm._current_cycle($1)'
    when 'admits' then 'adm.application a left join adm.programme p on p.id = a.programme1_id where a.org_id = $1 and a.student_id is not null and a.cycle_id = adm._current_cycle($1)'
    when 'payments' then 'adm.payment pm join adm.application a on a.id = pm.application_id left join adm.programme p on p.id = a.programme1_id where pm.org_id = $1 and a.cycle_id = adm._current_cycle($1)'
  end
$$;

-- Runs a report spec (no role check: callers check). spec: {dataset, columns[], filters[{col, op, value}], from, to, group_by, measure: count | sum:<col> | avg:<col>, limit}
-- Returns {columns:[{key,label,type}], rows:[...], grouped: bool}.
create or replace function adm._rb_run(p_org uuid, spec jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_variable
declare ds text := spec ->> 'dataset'; cols jsonb := adm._rb_cols(spec ->> 'dataset'); v_from text := adm._rb_from(spec ->> 'dataset');
        v_sel text[] := '{}'; v_where text := ''; f jsonb; c jsonb; k text; v text; v_meta jsonb := '[]'::jsonb; v_sql text; v_rows jsonb; g jsonb; m text; mc jsonb;
        v_limit int := least(greatest(coalesce(nullif(spec ->> 'limit', '')::int, 1000), 1), 5000);
begin
  if cols is null then raise exception 'Choose what to count'; end if;
  -- filters
  for f in select * from jsonb_array_elements(coalesce(spec -> 'filters', '[]'::jsonb)) loop
    c := cols -> (f ->> 'col');
    if c is null then raise exception 'Unknown column %', f ->> 'col'; end if;
    v := coalesce(f ->> 'value', '');
    v_where := v_where || ' and ' || case f ->> 'op'
      when 'eq' then format('lower((%s)::text) = lower(%L)', c ->> 'sql', v)
      when 'neq' then format('lower(coalesce((%s)::text, %L)) <> lower(%L)', c ->> 'sql', '', v)
      when 'in' then format('lower((%s)::text) = any (%L::text[])', c ->> 'sql', (select array_agg(lower(btrim(x))) from unnest(string_to_array(v, ',')) x))
      when 'contains' then format('(%s)::text ilike %L', c ->> 'sql', '%' || replace(replace(v, '%', ''), '_', '') || '%')
      when 'gt' then case when c ->> 'type' = 'd' then format('(%s) > %L::date', c ->> 'sql', v) else format('(%s)::numeric > %L::numeric', c ->> 'sql', v) end
      when 'lt' then case when c ->> 'type' = 'd' then format('(%s) < %L::date', c ->> 'sql', v) else format('(%s)::numeric < %L::numeric', c ->> 'sql', v) end
      when 'filled' then format('nullif((%s)::text, %L) is not null', c ->> 'sql', '')
      when 'empty' then format('nullif((%s)::text, %L) is null', c ->> 'sql', '')
      else null end;
    if v_where is null then raise exception 'Unknown filter'; end if;
    if f ->> 'op' in ('gt', 'lt') and c ->> 'type' = 'n' and v !~ '^-?[0-9]+(\.[0-9]+)?$' then raise exception 'A number filter needs a number'; end if;
    if f ->> 'op' in ('gt', 'lt') and c ->> 'type' = 'd' and v !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'A date filter needs a date'; end if;
  end loop;
  if nullif(spec ->> 'from', '') is not null then v_where := v_where || format(' and (%s) >= %L::date', cols -> 'date' ->> 'sql', spec ->> 'from'); end if;
  if nullif(spec ->> 'to', '') is not null then v_where := v_where || format(' and (%s) <= %L::date', cols -> 'date' ->> 'sql', spec ->> 'to'); end if;
  if nullif(spec ->> 'group_by', '') is not null then
    g := cols -> (spec ->> 'group_by');
    if g is null then raise exception 'Unknown column %', spec ->> 'group_by'; end if;
    m := coalesce(nullif(spec ->> 'measure', ''), 'count');
    if m = 'count' then mc := jsonb_build_object('sql', 'count(*)', 'label', 'How many');
    elsif m ~ '^(sum|avg):' then
      c := cols -> split_part(m, ':', 2);
      if c is null or c ->> 'type' <> 'n' then raise exception 'Add up or average a number column'; end if;
      mc := jsonb_build_object('sql', format('round(%s((%s)::numeric), 2)', split_part(m, ':', 1), c ->> 'sql'), 'label', case when m like 'sum:%' then 'Total ' else 'Average ' end || lower(c ->> 'label'));
    else raise exception 'Unknown measure'; end if;
    v_sql := format('select coalesce(jsonb_agg(jsonb_build_object(''key'', k, ''value'', n) order by %s), ''[]''::jsonb) from (select coalesce((%s)::text, ''Not set'') k, %s n from %s%s group by 1 limit %s) x',
                    case when spec ->> 'group_by' in ('month', 'date') then 'k' else 'n desc nulls last' end, g ->> 'sql', mc ->> 'sql', v_from, v_where, v_limit);
    execute v_sql into v_rows using p_org;
    return jsonb_build_object('grouped', true, 'columns', jsonb_build_array(jsonb_build_object('key', 'key', 'label', g ->> 'label', 'type', g ->> 'type'),
                              jsonb_build_object('key', 'value', 'label', mc ->> 'label', 'type', 'n')), 'rows', v_rows);
  end if;
  for k in select jsonb_array_elements_text(coalesce(spec -> 'columns', '[]'::jsonb)) loop
    c := cols -> k;
    if c is null then raise exception 'Unknown column %', k; end if;
    v_sel := v_sel || format('%L, %s', k, c ->> 'sql');
    v_meta := v_meta || jsonb_build_object('key', k, 'label', c ->> 'label', 'type', c ->> 'type');
  end loop;
  if cardinality(v_sel) = 0 then raise exception 'Choose at least one column'; end if;
  if cardinality(v_sel) > 20 then raise exception 'At most 20 columns'; end if;
  v_sql := format('select coalesce(jsonb_agg(r), ''[]''::jsonb) from (select jsonb_build_object(%s) r from %s%s order by %s desc nulls last limit %s) x',
                  array_to_string(v_sel, ', '), v_from, v_where, cols -> 'date' ->> 'sql', v_limit);
  execute v_sql into v_rows using p_org;
  return jsonb_build_object('grouped', false, 'columns', v_meta, 'rows', v_rows);
end $$;

create or replace function adm._rb_ok(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_org in (select adm.orgs_seeing_all())
$$;

create or replace function adm.report_run(p_org uuid, spec jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not adm._rb_ok(p_org) then raise exception 'Reports are for people who see every enquiry'; end if;
  return adm._rb_run(p_org, spec);
end $$;

create or replace function adm.report_columns() returns jsonb language sql immutable as $$
  select jsonb_build_object('enquiries', adm._rb_cols('enquiries'), 'applications', adm._rb_cols('applications'), 'offers', adm._rb_cols('offers'),
                            'admits', adm._rb_cols('admits'), 'payments', adm._rb_cols('payments'))
$$;

-- p: {id?, name, spec, chart, shared, schedule, send_to[]} (schedules: heads only, to office people of this institution)
create or replace function adm.save_report(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p ->> 'id', '')::bigint; r adm.report; v_to text[];
begin
  if not adm._rb_ok(p_org) then raise exception 'Reports are for people who see every enquiry'; end if;
  perform adm._rb_run(p_org, (p -> 'spec') || '{"limit":1}'::jsonb);    -- a bad spec is refused now, not at send time
  select coalesce(array_agg(distinct lower(btrim(x))), '{}') into v_to from jsonb_array_elements_text(coalesce(p -> 'send_to', '[]'::jsonb)) x where btrim(x) <> '';
  if coalesce(p ->> 'schedule', 'none') <> 'none' then
    if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head schedules reports'; end if;
    if cardinality(v_to) = 0 then raise exception 'Say who gets it'; end if;
    if exists (select 1 from unnest(v_to) e where not exists (select 1 from adm.staff_people(p_org) s where lower(s.email) = e)) then
      raise exception 'Scheduled reports go only to office people of this institution';
    end if;
  end if;
  if v_id is not null then
    select * into r from adm.report where id = v_id and org_id = p_org;
    if r.id is null or (r.owner_id <> auth.uid() and not adm.has_role(p_org, 'head')) then raise exception 'You can change only your own reports'; end if;
    update adm.report set name = btrim(p ->> 'name'), spec = p -> 'spec', chart = coalesce(nullif(p ->> 'chart', ''), 'table'), shared = coalesce((p ->> 'shared')::boolean, false),
           schedule = coalesce(nullif(p ->> 'schedule', ''), 'none'), send_to = v_to, updated_at = now() where id = v_id;
  else
    insert into adm.report (org_id, owner_id, name, spec, chart, shared, schedule, send_to)
    values (p_org, auth.uid(), btrim(p ->> 'name'), p -> 'spec', coalesce(nullif(p ->> 'chart', ''), 'table'), coalesce((p ->> 'shared')::boolean, false),
            coalesce(nullif(p ->> 'schedule', ''), 'none'), v_to)
    returning id into v_id;
  end if;
  return v_id;
end $$;

create or replace function adm.delete_report(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from adm.report where id = p_id and org_id = p_org and (owner_id = auth.uid() or adm.has_role(p_org, 'head'));
  if not found then raise exception 'You can remove only your own reports'; end if;
end $$;

create or replace function adm.reports_mine(p_org uuid) returns table (id bigint, name text, spec jsonb, chart text, shared boolean, schedule text, send_to text[], mine boolean, last_sent_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, r.name, r.spec, r.chart, r.shared, r.schedule, r.send_to, r.owner_id = auth.uid(), r.last_sent_at from adm.report r
   where r.org_id = p_org and adm._rb_ok(p_org) and (r.owner_id = auth.uid() or r.shared or adm.has_role(p_org, 'head')) order by r.name
$$;

-- The schedule (the job, daily 07:30 India time): due reports are emailed as a short table (first 25 rows) with a link to the full report.
create or replace function adm.reports_send_due() returns integer
language plpgsql security definer set search_path = '' as $$
declare r adm.report; res jsonb; v_body text; e text; vj jsonb; v_sent int := 0; v_dow int := extract(isodow from now() at time zone 'Asia/Kolkata'); v_day int := extract(day from now() at time zone 'Asia/Kolkata');
begin
  for r in select x.* from adm.report x where x.schedule <> 'none' and cardinality(x.send_to) > 0 and adm.writable(x.org_id) and adm.subscribed(x.org_id)
             and (x.last_sent_at is null or x.last_sent_at < now() - interval '20 hours')
             and (x.schedule = 'daily' or (x.schedule = 'weekly' and v_dow = 1) or (x.schedule = 'monthly' and v_day = 1)) loop
    begin
      res := adm._rb_run(r.org_id, r.spec || '{"limit":25}'::jsonb);
      v_body := r.name || E'\n' || (select string_agg(c ->> 'label', ' | ' order by ord) from jsonb_array_elements(res -> 'columns') with ordinality t(c, ord));
      for vj in select x from jsonb_array_elements(res -> 'rows') x loop
        v_body := v_body || E'\n' || (select string_agg(coalesce(vj ->> (c ->> 'key'), ''), ' | ' order by ord) from jsonb_array_elements(res -> 'columns') with ordinality t(c, ord));
      end loop;
      v_body := v_body || case when jsonb_array_length(res -> 'rows') = 0 then E'\n(nothing)' else '' end
             || E'\n\nThe full report: https://admissions.campustwin.org/reports/custom/' || r.id;
      perform set_config('adm.wok', r.org_id::text, true);
      foreach e in array r.send_to loop
        insert into adm.outbox (org_id, channel, to_addr, subject, body, why, status, next_try_at)
        values (r.org_id, 'email', e, left('Report: ' || r.name, 200), left(v_body, 3990), 'one', adm._sender_state_ch(r.org_id, 'email'), now());
      end loop;
      update adm.report set last_sent_at = now() where id = r.id;
      v_sent := v_sent + 1;
    exception when others then
      raise notice 'report % not sent: %', r.id, sqlerrm;
    end;
  end loop;
  return v_sent;
end $$;

do $c$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('adm-reports', '0 2 * * *', 'select adm.reports_send_due()');
  end if;
exception when others then raise notice 'admissions report job not scheduled: %', sqlerrm;
end $c$;

alter table adm.report enable row level security;
revoke all on adm.report from public, anon, authenticated;
grant all on adm.report to service_role;
grant usage, select on all sequences in schema adm to authenticated, service_role;

revoke execute on all functions in schema adm from public, anon;
revoke execute on function adm._rb_from(text), adm._rb_run(uuid, jsonb), adm.reports_send_due() from authenticated;
grant execute on function adm.reports_send_due() to service_role;
grant execute on function adm._rb_cols(text), adm._rb_ok(uuid), adm.report_run(uuid, jsonb), adm.report_columns(), adm.save_report(uuid, jsonb), adm.delete_report(uuid, bigint),
  adm.reports_mine(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
