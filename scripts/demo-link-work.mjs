// Combo demo for the LINK-D work links (0590-0596) on the combo account Westbridge University (scripts/demo-link-combo.mjs
// first). Switches on, for Westbridge's account only:
//   desk_*_requests (6)          Desk queues appear in each product's Requests inbox (mapping kept by desk.demo_extend_link,
//                                so it survives the nightly Desk demo rebuild); Westbridge students/staff get "My requests"
//   campustwin_placement_nirf    Accreditation (NIRF, NAAC 5.2) shows the Placement demo's graduating batch
//   alumni_campustwin_surveys    a made-up OBE alumni survey on a Westbridge North programme is sent to the Alumni demo, three
//                                demo alumni answer, the answers come back as "alumni_product"
//   placement_alumni_referrals   a demo alumna's approved referral offer reaches the Placement demo office
//   ops_hr_gate_attendance       a Westbridge North staff scan at the Main Gate becomes an HR demo attendance punch
// Everything made here is labelled "(demo)". Usage (repo root):
//   node scripts/demo-link-work.mjs           switch on and show data flowing
//   node scripts/demo-link-work.mjs --remove  switch off and remove what this script made
import { readFileSync } from "node:fs";

const env = Object.fromEntries(readFileSync(".env.tokens.local", "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
if (!env.SUPABASE_REF || !env.SUPABASE_ACCESS_TOKEN) throw new Error("SUPABASE_REF and SUPABASE_ACCESS_TOKEN are needed in .env.tokens.local");
async function sql(query) {
  const r = await fetch(`https://api.supabase.com/v1/projects/${env.SUPABASE_REF}/database/query`, {
    method: "POST", headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify({ query }),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(t.slice(0, 800));
  return JSON.parse(t);
}

const KEYS = ["desk_campustwin_requests", "desk_hr_requests", "desk_finance_requests", "desk_ops_requests", "desk_alumni_requests", "desk_placement_requests",
  "campustwin_placement_nirf", "alumni_campustwin_surveys", "placement_alumni_referrals", "ops_hr_gate_attendance"];
const KEYLIST = KEYS.map((k) => `'${k}'`).join(", ");
const ACC = `(select o.account_id from public.university u join core.organisation o on o.id = u.org_id where u.slug = 'westbridge')`;
const CAMPUS = `(select s.id from public.school s where s.slug = 'westbridge-north')`;

const REMOVE = `
do $$
declare v_acc uuid := ${ACC}; v_desk uuid := (select org_id from desk.demo_site limit 1); v_al uuid := (select org_id from alum.demo_site limit 1);
        v_plc uuid := (select org_id from plc.demo_site limit 1); v_hr uuid := (select org_id from hr.demo_site limit 1); r record;
begin
  delete from core.link_setting where account_id = v_acc and link_key in (${KEYLIST});
  delete from desk.link_inbox where org_id = v_desk;
  for r in select * from core.link_survey where account_id = v_acc loop
    delete from alum.survey where id = r.alum_survey_id;
    delete from acad.obe_survey where id = r.obe_survey_id and title like '%(demo)';
  end loop;
  delete from core.link_survey where account_id = v_acc;
  delete from acad.obe_survey where school_id = ${CAMPUS} and title like '%(demo)';
  delete from acad.programme_outcome where school_id = ${CAMPUS} and statement like '%(demo)';
  delete from plc.referral where org_id = v_plc and source_product = 'alumni'
     and source_ref in (select 'alum-job:' || j.id from alum.job j where j.org_id = v_al and j.title like '%(demo)');
  delete from alum.job where org_id = v_al and title like '%(demo)';
  delete from hr.punch p using hr.punch_raw x join hr.punch_device d on d.id = x.device_id
   where d.org_id = v_hr and d.model like 'ops-gate:%' and p.org_id = v_hr and p.employee_id = x.employee_id and p.punched_at = x.punched_at and p.source = 'device';
  delete from hr.punch_device where org_id = v_hr and model like 'ops-gate:%';
  delete from ops.gate_log where school_id = ${CAMPUS} and note = 'demo-link-work';
end $$;
select count(*) as links_on from core.link_setting where account_id = ${ACC} and link_key in (${KEYLIST}) and enabled;`;

const SETUP = `
do $$
declare v_acc uuid := ${ACC}; v_school bigint := ${CAMPUS}; v_desk uuid := (select org_id from desk.demo_site limit 1);
        v_al uuid := (select org_id from alum.demo_site limit 1); v_hr uuid := (select org_id from hr.demo_site limit 1);
        v_prog bigint; v_year bigint; v_s bigint; v_items jsonb; v_as bigint; m record; q record; v_ans jsonb; n int := 0;
        v_staff record; v_emp bigint; v_gate bigint; v_mem record;
begin
  if v_acc is null or v_school is null then raise exception 'Westbridge not found'; end if;
  if v_desk is null or core.account_of_org(v_desk) <> v_acc then raise exception 'Run scripts/demo-link-combo.mjs first (the Desk demo is not in Westbridge''s account)'; end if;
  insert into core.link_setting (account_id, link_key, enabled, updated_by_email)
  select v_acc, k, true, 'demo-link-work' from unnest(array[${KEYLIST}]) k
  on conflict (account_id, link_key) do update set enabled = true, updated_at = now(), updated_by_email = 'demo-link-work';

  -- Desk: demo queues for every product (the nightly Desk rebuild runs this again)
  perform desk.demo_extend_link(v_desk, '{}'::jsonb);

  -- OBE alumni survey on a Westbridge North programme, sent to the Alumni demo; three demo alumni answer
  select p.id into v_prog from public.programme p where p.school_id = v_school order by p.id limit 1;
  select y.id into v_year from public.academic_year y where y.school_id = v_school and y.is_current limit 1;
  if v_prog is not null and v_year is not null and not exists (select 1 from acad.obe_survey where school_id = v_school and title like '%(demo)') then
    insert into acad.programme_outcome (school_id, programme_id, code, statement) values
      (v_school, v_prog, 'DPO1', 'Apply knowledge of the discipline to solve real problems (demo)'),
      (v_school, v_prog, 'DPO2', 'Communicate clearly with colleagues and the public (demo)'),
      (v_school, v_prog, 'DPO3', 'Work ethically in teams (demo)')
    on conflict do nothing;
    insert into acad.obe_survey (school_id, academic_year_id, kind, programme_id, title, status, opened_at, link_token)
    values (v_school, v_year, 'alumni', v_prog, 'Alumni survey: programme outcomes (demo)', 'open', now(), encode(gen_random_bytes(24), 'hex')) returning id into v_s;
    insert into acad.obe_survey_item (school_id, survey_id, seq, po_id, prompt)
    select v_school, v_s, row_number() over (order by po.code), po.id, po.code || ': ' || po.statement
      from acad.programme_outcome po where po.programme_id = v_prog and po.statement like '%(demo)';
    select jsonb_agg(jsonb_build_object('id', i.id, 'prompt', i.prompt) order by i.seq) into v_items from acad.obe_survey_item i where i.survey_id = v_s;
    perform core.emit_link_event_school(v_school, 'campustwin', 'obe_survey.sent', jsonb_build_object('survey_id', v_s, 'title', 'Alumni survey: programme outcomes (demo)',
      'scale_max', 5, 'closes_at', null, 'batch_year', null, 'institution', (select name from public.school where id = v_school),
      'programme', (select code || ' ' || name from public.programme where id = v_prog), 'items', v_items), 'obe_survey.sent:' || v_s);
    perform core.link_dispatch(200);
    select alum_survey_id into v_as from core.link_survey where obe_survey_id = v_s;
    if v_as is not null then
      for m in select id from alum.member where org_id = v_al and status = 'verified' and merged_into is null order by id limit 3 loop
        n := n + 1; v_ans := '{}'::jsonb;
        for q in select id from alum.survey_question where survey_id = v_as order by pos loop v_ans := v_ans || jsonb_build_object(q.id::text, 3 + ((n + q.id::int) % 3)); end loop;
        insert into alum.survey_done (survey_id, member_id, org_id) values (v_as, m.id, v_al) on conflict do nothing;
        insert into alum.survey_response (org_id, survey_id, member_id, answers) values (v_al, v_as, null, v_ans);
      end loop;
    end if;
  end if;

  -- a demo alumna's referral offer (approved by the office) for the placement cell
  select * into v_mem from alum.member where org_id = v_al and status = 'verified' and merged_into is null and company is not null order by id limit 1;
  if v_mem.id is not null and not exists (select 1 from alum.job where org_id = v_al and title like '%(demo)') then
    insert into alum.job (org_id, title, company, location, job_type, member_id, description, status)
    values (v_al, 'Graduate engineer trainee: I can refer (demo)', v_mem.company, 'Bengaluru', 'referral_offer', v_mem.id,
            'Our team is hiring freshers from CSE and ECE. Send me your CV through the alumni network and I will refer you.', 'open');
  end if;

  -- a staff scan at Westbridge North's Main Gate, matched to an HR demo employee by machine code
  select s.id, s.full_name, s.employee_code into v_staff from public.staff s where s.school_id = v_school and s.employee_code is not null order by s.id limit 1;
  select e.id into v_emp from hr.employee e where e.org_id = v_hr and e.status = 'active' order by e.id limit 1;
  select u.id into v_gate from ops.ops_unit u where u.school_id = v_school and u.kind = 'gate' and u.name = 'Main Gate' limit 1;
  if v_staff.id is not null and v_emp is not null and v_gate is not null and not exists (select 1 from ops.gate_log where school_id = v_school and note = 'demo-link-work') then
    if not exists (select 1 from hr.employee_work w where w.org_id = v_hr and lower(w.device_code) = lower(v_staff.employee_code)) then
      insert into hr.employee_work (org_id, employee_id, device_code) values (v_hr, v_emp, v_staff.employee_code)
      on conflict (org_id, employee_id) do update set device_code = excluded.device_code;
    end if;
    insert into ops.gate_log (school_id, ops_unit_id, at, direction, subject, staff_id, label, source, note)
    values (v_school, v_gate, date_trunc('minute', now()) - interval '50 minutes', 'in', 'staff', v_staff.id, v_staff.full_name, 'scan', 'demo-link-work');
  end if;
  perform core.link_dispatch(200);
  perform core.link_dispatch(200);
end $$;
select
  (select count(*) from core.link_setting where account_id = ${ACC} and link_key in (${KEYLIST}) and enabled) as links_on,
  (select count(*) from desk.link_inbox where org_id = (select org_id from desk.demo_site limit 1)) as desk_queues_mapped,
  (select count(*) from acad.obe_survey_response r join acad.obe_survey s on s.id = r.survey_id where s.school_id = ${CAMPUS} and r.source = 'alumni_product') as alumni_answers_in_campustwin,
  (select count(*) from plc.referral where org_id = (select org_id from plc.demo_site limit 1) and source_product = 'alumni') as referrals_in_placement,
  (select count(*) from hr.punch_raw x join hr.punch_device d on d.id = x.device_id where d.org_id = (select org_id from hr.demo_site limit 1) and d.model like 'ops-gate:%') as gate_punches_in_hr,
  (select count(*) from core.link_event where account_id = ${ACC} and status = 'dead') as dead_events;`;

if (process.argv.includes("--dry")) {
  // rolled back: checks the set-up runs
  await sql(`begin; ${SETUP.slice(0, SETUP.lastIndexOf("end $$;") + 7)} rollback;`);
  console.log("Dry run OK (rolled back).");
} else if (process.argv.includes("--remove")) {
  const out = await sql(REMOVE);
  console.log(`Removed. LINK-D links still on for Westbridge: ${out[0]?.links_on ?? 0}`);
} else {
  const out = await sql(SETUP);
  const r = out[0] ?? {};
  console.log("LINK-D work links on Westbridge University (combo demo):");
  for (const [k, v] of Object.entries(r)) console.log(`  ${k}: ${v}`);
  console.log("See: Desk demo > Settings > Linked products (queues); HR / Finance / Ops / Alumni / Placement demo > Requests;");
  console.log("     Westbridge North > Accreditation (NIRF, NAAC 5.2 from Placement) and NBA > Surveys; Placement demo > Alumni referrals; HR demo > Shifts and punches.");
}
