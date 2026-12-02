// People links demo (LINK-B, 0570-0576) on the combo account Westbridge University (run scripts/demo-link-combo.mjs first).
// Switches on: Staff from HR, Students to Placement, Graduates to Alumni, Holidays from HR (CampusTwin and Desk), then
//   - links five Westbridge North teachers to HR demo employees (as the office would on the staff matching screen); HR
//     now owns their name and phone, and their HR departments come from CampusTwin; the other HR employees wait on the
//     CampusTwin staff matching screen;
//   - sends Westbridge final-year students to the Placement demo;
//   - marks three final-year City Campus students graduated (one allows her email) so they reach the Alumni demo;
//   - copies the HR demo holidays to the three campus calendars and the Desk demo.
// Everything is delivered at once (link dispatcher). The links stay healthy across the nightly demo rebuilds
// (link-people-nightly re-finds employees by code and resends).
// Usage (repo root):  node scripts/demo-link-people.mjs           switch on and show data flowing
//                     node scripts/demo-link-people.mjs --remove  switch off and put the demo data back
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

const KEYS = `('campustwin_hr_staff', 'campustwin_placement_students', 'campustwin_alumni_graduates', 'campustwin_hr_holidays', 'desk_hr_holidays')`;
const ACC = `(select o.account_id from public.university u join core.organisation o on o.id = u.org_id where u.slug = 'westbridge')`;
const TAG = "demo-link-people";

if (process.argv.includes("--remove")) {
  await sql(`
    do $$
    declare v_acc uuid := ${ACC}; v_ids bigint[];
    begin
      if v_acc is null then raise exception 'Westbridge University not found'; end if;
      perform set_config('link.applying', 'on', true);
      -- staff get back the name, phone and leaving date they had before HR took over
      update public.staff s set full_name = coalesce(l.prior ->> 'name', s.full_name), phone = l.prior ->> 'phone', left_on = (l.prior ->> 'left_on')::date
        from core.link_staff l where l.account_id = v_acc and l.staff_id = s.id;
      delete from core.link_staff where account_id = v_acc;
      delete from core.link_staff_offer where account_id = v_acc;
      -- HR departments made from CampusTwin that nobody uses
      delete from hr.department d using core.link_department l
       where l.account_id = v_acc and d.id = l.hr_department_id and d.org_id = l.hr_org
         and not exists (select 1 from hr.employee e where e.department_id = d.id);
      delete from core.link_department where account_id = v_acc;
      -- holiday copies
      delete from public.event e using core.link_holiday l where l.account_id = v_acc and l.target = 'campustwin' and e.id = l.target_id;
      delete from desk.holiday h using core.link_holiday l where l.account_id = v_acc and l.target = 'desk' and h.id = l.target_id;
      delete from core.link_holiday where account_id = v_acc;
      -- students sent to Placement / Alumni (the demos' own sample rows stay)
      delete from plc.student where org_id in (select core.account_orgs(v_acc, 'placement')) and source_product = 'campustwin' and source_ref ~ '^[0-9]+$';
      delete from alum.member where org_id in (select core.account_orgs(v_acc, 'alumni')) and source_product = 'campustwin' and source_ref ~ '^[0-9]+$';
      -- the three demo graduates are students again
      select array(select jsonb_array_elements_text(settings -> 'demo_students')::bigint) into v_ids
        from core.link_setting where account_id = v_acc and link_key = 'campustwin_alumni_graduates';
      if v_ids is not null then
        update public.student set status = 'active', left_on = null, exit_remark = null where id = any (v_ids) and status = 'alumni';
        delete from acad.student_alumni_share where student_id = any (v_ids);
      end if;
      delete from core.link_setting where account_id = v_acc and link_key in ${KEYS};
      perform set_config('link.applying', 'off', true);
    end $$;`);
  console.log("Removed: people links switched off for Westbridge and the demo data put back.");
} else {
  const ready = await sql(`select ${ACC} as acc,
      (select string_agg(p.code, ',' order by p.code) from core.product p where core.account_subscribed(${ACC}, p.code)) as products`);
  if (!ready[0]?.acc) throw new Error("Westbridge University not found");
  for (const p of ["campustwin", "hr", "placement", "alumni", "desk"]) {
    if (!(ready[0].products ?? "").split(",").includes(p)) throw new Error(`Westbridge's account has no ${p}: run node scripts/demo-link-combo.mjs first`);
  }
  await sql(`
    do $$
    declare v_acc uuid := ${ACC}; v_hr uuid; v_grads bigint[]; r record; i int := 0;
    begin
      insert into core.link_setting (account_id, link_key, enabled, settings, updated_by_email)
      select v_acc, k, true, d.default_settings, '${TAG}' from unnest(array['campustwin_hr_staff', 'campustwin_placement_students',
             'campustwin_alumni_graduates', 'campustwin_hr_holidays', 'desk_hr_holidays']) k join core.link_def d on d.key = k
      on conflict (account_id, link_key) do update set enabled = true, updated_at = now(), updated_by_email = '${TAG}';

      -- five Westbridge North teachers <-> HR demo teachers (office confirmation), unless already linked
      select o into v_hr from core.account_orgs(v_acc, 'hr') o limit 1;
      for r in
        with ct as (select s.id, row_number() over (order by s.employee_code) n from public.staff s
                     where s.school_id = 14 and s.role = 'subject_teacher' and s.left_on is null
                       and not exists (select 1 from core.link_staff l where l.staff_id = s.id) order by s.employee_code limit 5),
             hr as (select e.id, row_number() over (order by e.code) n from hr.employee e
                     where e.org_id = v_hr and e.status = 'active' and e.staff_category is distinct from 'admin'
                       and e.code in ('E009', 'E011', 'E012', 'E013', 'E014')
                       and not exists (select 1 from core.link_staff l where l.hr_org = v_hr and l.employee_id = e.id))
        select ct.id staff, hr.id emp from ct join hr using (n)
      loop
        perform core.link_staff_pair(v_acc, r.staff, v_hr, r.emp, 'office', '${TAG}');
        i := i + 1;
      end loop;
      -- every other HR employee waits on the CampusTwin staff matching screen
      insert into core.link_staff_offer (account_id, direction, hr_org, employee_id, name, code, detail)
      select v_acc, 'to_campustwin', v_hr, x.id, left(x.name, 200), x.code, left(concat_ws(' · ', x.designation, x.department), 300)
        from hr.link_roster(v_hr) x
       where x.status <> 'left' and not exists (select 1 from core.link_staff l where l.hr_org = v_hr and l.employee_id = x.id)
      on conflict (hr_org, employee_id) where direction = 'to_campustwin' do nothing;

      -- three graduates at the City Campus (remembered for --remove); the first allows her email
      select array_agg(x) into v_grads from (select x from public.link_placement_eligible(15, '{}'::jsonb) x order by x desc limit 3) z;
      if v_grads is null then raise exception 'No final-year students at Westbridge City Campus'; end if;
      update core.link_setting set settings = settings || jsonb_build_object('demo_students', to_jsonb(v_grads))
       where account_id = v_acc and link_key = 'campustwin_alumni_graduates' and not (settings ? 'demo_students');
      -- 0616: colleges send only convocation graduates by default; the demo marks its three graduates directly
      update core.link_setting set settings = settings || '{"college_source": "any"}'::jsonb
       where account_id = v_acc and link_key = 'campustwin_alumni_graduates';
      select array(select jsonb_array_elements_text(settings -> 'demo_students')::bigint) into v_grads
        from core.link_setting where account_id = v_acc and link_key = 'campustwin_alumni_graduates';
      insert into acad.student_alumni_share (student_id, school_id, share_email) values (v_grads[1], 15, true) on conflict (student_id) do nothing;

      perform core.link_departments_send(v_acc);
      perform core.link_placement_send(v_acc);
      perform core.link_holidays_send(v_acc);
      update public.student set status = 'alumni', left_on = current_date, exit_remark = 'Graduated (demo)'
       where id = any (v_grads) and status = 'active';
      perform core.link_graduates_send(v_acc);
    end $$;`);
  for (let i = 0; i < 6; i++) {
    const [d] = await sql(`select core.link_dispatch(200) as r`);
    const r = d.r;
    if (!r.done && !r.retry && !r.skipped) break;
  }
  const [s] = await sql(`
    with a as (select ${ACC} acc)
    select (select count(*) from core.link_staff, a where account_id = a.acc) as staff_linked,
           (select count(*) from core.link_staff_offer, a where account_id = a.acc and status = 'pending') as staff_waiting,
           (select count(*) from core.link_department, a where account_id = a.acc) as departments,
           (select count(*) from plc.student where org_id in (select core.account_orgs((select acc from a), 'placement')) and source_product = 'campustwin' and source_ref ~ '^[0-9]+$') as placement_students,
           (select count(*) from alum.member where org_id in (select core.account_orgs((select acc from a), 'alumni')) and source_product = 'campustwin' and source_ref ~ '^[0-9]+$') as alumni_pending,
           (select count(*) from core.link_holiday, a where account_id = a.acc and target = 'campustwin') as campus_holidays,
           (select count(*) from core.link_holiday, a where account_id = a.acc and target = 'desk') as desk_holidays,
           (select count(*) from core.link_event, a where account_id = a.acc and status = 'dead') as dead_letters`);
  console.log("People links on for Westbridge University:");
  for (const [k, v] of Object.entries(s)) console.log(`  ${k.replace(/_/g, " ")}: ${v}`);
  console.log("See: CampusTwin (erp@westbridge.kv.demo) Settings > Linked products and > Staff matching; Manage > Assigned teachers ('from HR');");
  console.log("     Calendar (holidays 'from HR'); HR demo Organisation (departments 'from CampusTwin'); Placement students; Alumni pending; Desk holidays.");
}
