// Money links demo (LINK-C, 0580-0585) on the combo account (Westbridge University: CampusTwin + Operations, with the HR demo
// and the Finance demo trust + sister school; run scripts/demo-link-combo.mjs first).
//   - switches the four money links on for the account (fees, payroll, purchases and fines, assets and repairs);
//   - sends every Westbridge campus and the HR demo organisation to the Finance demo TRUST's books (the sister school gets none,
//     which shows that a second set of books receives nothing unless chosen);
//   - brings in existing records: fees of all three Westbridge campuses from 1 Sep 2026, North store purchases, library fines, assets and work
//     orders, and the HR demo's approved and paid payroll runs and challans;
//   - runs the dispatcher until the queue is empty and prints what was posted, what waits for an approver and what failed.
// The nightly Finance demo rebuild replays the last 30 days of these postings into the new demo books (0585).
// Usage (repo root):  node scripts/demo-link-money.mjs           switch on and post
//                     node scripts/demo-link-money.mjs --remove  switch off, clear routes, maps and link rows (posted vouchers
//                                                                stay in the demo books until the nightly rebuild)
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

const KEYS = "array['campustwin_finance_fees', 'hr_finance_payroll', 'ops_finance_purchases', 'ops_finance_assets']";
const ACC = "(select o.account_id from public.university u join core.organisation o on o.id = u.org_id where u.slug = 'westbridge')";
const TRUST = "(select org_id from fin.demo_site limit 1)";

if (process.argv.includes("--remove")) {
  const out = await sql(`
    delete from core.link_setting where account_id = ${ACC} and link_key = any(${KEYS});
    delete from core.link_fin_route where account_id = ${ACC};
    delete from fin.link_map where org_id in (select core.account_orgs(${ACC}, 'finance')) and link_key = any(${KEYS});
    delete from core.link_fin_fee_line where org_id in (select core.account_orgs(${ACC}, 'finance'));
    delete from core.link_fin_voucher where account_id = ${ACC};
    delete from core.link_fin_party where account_id = ${ACC};
    delete from core.link_fin_asset where account_id = ${ACC};
    update core.link_event set status = 'skipped', last_error = 'demo-link-money --remove', done_at = now()
     where account_id = ${ACC} and status = 'pending'
       and kind in (select h.event_kind from core.link_handler h where h.link_key = any(${KEYS}));
    select count(*) as on_links from core.link_setting where account_id = ${ACC} and link_key = any(${KEYS}) and enabled;`);
  console.log(`Removed. Money links on for Westbridge: ${out[0]?.on_links ?? 0}. Posted vouchers stay in the demo books until the nightly rebuild.`);
  process.exit(0);
}

const setup = await sql(`
  do $$
  declare v_acc uuid := ${ACC}; v_trust uuid := ${TRUST}; v_hr uuid := (select org_id from hr.demo_site limit 1);
  begin
    if v_acc is null then raise exception 'Westbridge University not found'; end if;
    if v_trust is null or core.account_of_org(v_trust) <> v_acc then raise exception 'Run scripts/demo-link-combo.mjs first (the Finance demo is not in the Westbridge account)'; end if;
    insert into core.link_setting (account_id, link_key, enabled, settings, updated_by_email)
    select v_acc, k, true, '{}'::jsonb, 'demo-link-money' from unnest(${KEYS}) k
    on conflict (account_id, link_key) do update set enabled = true, updated_at = now(), updated_by_email = 'demo-link-money';
    insert into core.link_fin_route (account_id, source_ref, org_id)
    select v_acc, x.ref, v_trust from (select 'school:' || s as ref from core.account_schools(v_acc) s union all select 'org:' || h from core.account_orgs(v_acc, 'hr') h) x
    on conflict (account_id, source_ref) do update set org_id = excluded.org_id, set_at = now();
    insert into core.audit_event (org_id, product_code, actor_email, action, entity, entity_id, data)
    values (v_trust, 'finance', 'demo-link-money', 'link.switched_on', 'link', 'money links', jsonb_build_object('account', v_acc));
  end $$;
  select (select org_id from hr.demo_site limit 1) as hr,
         (select s.id from public.school s where s.slug = 'westbridge-north') as north,
         ${TRUST} as trust;`);
const { hr, north } = setup[0];
// A little Operations activity at Westbridge North so each money link shows a posting: the approved grain order arrives,
// a returned book's fine is paid, and the projector work order is finished by its vendor. Each goes through the same
// table triggers as the app (only when still in its earlier state, so running this again changes nothing).
const act = await sql(`
  do $$
  declare r record; v_item bigint;
  begin
    perform set_config('opsd.pr_ok', 'on', true);
    for r in select * from ops.inventory_purchase_request where school_id = ${north} and status in ('approved', 'ordered') order by id limit 1 loop
      v_item := r.item_id;
      if v_item is null then
        select id into v_item from ops.inventory_item where school_id = r.school_id and store_unit_id = r.store_unit_id and lower(name) = lower(r.item_name);
        if v_item is null then
          insert into ops.inventory_item (school_id, store_unit_id, name, unit) values (r.school_id, r.store_unit_id, r.item_name, r.unit) returning id into v_item;
        end if;
      end if;
      insert into ops.inventory_move (school_id, item_id, kind, qty, note, request_id) values (r.school_id, v_item, 'received', r.qty, 'Purchase request #' || r.id || ' (demo)', r.id);
      update ops.inventory_purchase_request set status = 'received', item_id = v_item, received_qty = r.qty, received_at = now() where id = r.id;
    end loop;
    update ops.library_issue set fine_paid = true, fine_settled_at = now()
     where id = (select id from ops.library_issue where school_id = ${north} and returned_on is not null and fine_amount > 0 and not fine_paid order by fine_amount desc limit 1);
    update ops.work_order set status = 'done', finished_at = now(), vendor_cost = 4800
     where id = (select id from ops.work_order where school_id = ${north} and status <> 'done' and vendor is not null order by id limit 1);
  end $$;
  select (select count(*) from ops.inventory_purchase_request where school_id = ${north} and status = 'received') as received,
         (select count(*) from ops.library_issue where school_id = ${north} and fine_paid and not fine_waived) as fines_paid,
         (select count(*) from ops.work_order where school_id = ${north} and status = 'done' and vendor_cost > 0) as repairs;`);
console.log("Operations activity:", JSON.stringify(act[0]));
const sent = await sql(`
  select fees.link_backfill(${north}, date '2026-09-01', 2000) as fees,
         -- every campus's bills, so the overview's reconciliation (0679) agrees for City and Health Sciences too
         (select jsonb_agg(fees.link_backfill(s.id, date '2026-09-01', 2000)) from public.school s where s.slug in ('westbridge-city', 'westbridge-health')) as other_campuses,
         ops.link_purchase_backfill(${north}, date '2026-01-01') as purchases,
         ops.link_asset_backfill(${north}, date '2026-01-01') as assets,
         ${hr ? `hr.link_backfill('${hr}', date '2026-04-01')` : "null"} as payroll;`);
console.log("Sent:", JSON.stringify(sent[0]));

for (let i = 0; i < 40; i++) {
  const [d] = await sql(`select core.link_dispatch(200) as r, (select count(*) from core.link_event where account_id = ${ACC} and status = 'pending' and next_try <= now()) as due`);
  process.stdout.write(`dispatch ${i + 1}: ${JSON.stringify(d.r)} due ${d.due}\n`);
  if (Number(d.due) === 0) break;
}

const sum = await sql(`
  select l.link_key, case when v.id is null then 'gone' when v.status = 'draft' then l.state else v.status end as state, count(*) as n, sum(abs(l.amount)) as amount
    from core.link_fin_voucher l left join fin.voucher v on v.id = l.voucher_id
   where l.account_id = ${ACC} group by 1, 2 order by 1, 2;`);
console.log("\nPostings in the Finance demo trust:");
for (const r of sum) console.log(`  ${r.link_key.padEnd(26)} ${String(r.state).padEnd(18)} ${String(r.n).padStart(5)}  Rs ${Number(r.amount).toLocaleString("en-IN")}`);
const dead = await sql(`select kind, status, left(last_error, 160) as error, count(*) as n from core.link_event
   where account_id = ${ACC} and status in ('dead', 'pending') and attempts > 0 group by 1, 2, 3 order by 4 desc limit 10;`);
if (dead.length) { console.log("\nNot posted (shown in Finance > Linked postings and the console):"); for (const r of dead) console.log(`  ${r.n} x ${r.kind} (${r.status}): ${r.error}`); }
const assets = await sql(`select status, count(*) as n from core.link_fin_asset where account_id = ${ACC} group by 1`);
console.log("\nAssets from Operations:", assets.map((a) => `${a.n} ${a.status}`).join(", ") || "none");
console.log("\nSee it: finance.campustwin.org (Finance demo, Owner or Finance Head) > Linked postings.");
