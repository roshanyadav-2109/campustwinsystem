// Combo demo for product linking (LINK-A, 0560-0564): puts the demo organisations of Eternity HR, Finance (trust and
// sister school), Desk, Alumni and Placement into the account of the sample university Westbridge (CampusTwin +
// Operations), so Westbridge shows every product in Settings > Linked products and in the console's Accounts page.
// Link builders switch their links on for this account in their own demos. The grouping survives the nightly demo
// rebuilds (core.account_pin). Every move is recorded in core.audit_event.
// Usage (repo root):  node scripts/demo-link-combo.mjs           put them together
//                     node scripts/demo-link-combo.mjs --remove  give each demo its own account again
import { readFileSync } from "node:fs";

const env = Object.fromEntries(readFileSync(".env.tokens.local", "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
if (!env.SUPABASE_REF || !env.SUPABASE_ACCESS_TOKEN) throw new Error("SUPABASE_REF and SUPABASE_ACCESS_TOKEN are needed in .env.tokens.local");
async function sql(query) {
  const r = await fetch(`https://api.supabase.com/v1/projects/${env.SUPABASE_REF}/database/query`, {
    method: "POST", headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify({ query }),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(t.slice(0, 500));
  return JSON.parse(t);
}

const DEMO_ORGS = `(select org_id from hr.demo_site union select org_id from fin.demo_site union select o.id from core.organisation o
   where o.name = 'Demo — Sister School' and o.billing_email = (select x.billing_email from core.organisation x join fin.demo_site f on f.org_id = x.id)
   union select org_id from desk.demo_site union select org_id from alum.demo_site union select org_id from plc.demo_site)`;

if (process.argv.includes("--remove")) {
  const out = await sql(`
    do $$
    declare r record; v_trust uuid;
    begin
      for r in select o.id from core.organisation o where o.id in ${DEMO_ORGS}
                and o.account_id = (select uo.account_id from public.university u join core.organisation uo on uo.id = u.org_id where u.slug = 'westbridge') loop
        perform core.account_detach_org(r.id, 'demo-link-combo --remove');
      end loop;
      -- the Finance demo trust and its sister school stay one customer
      select f.org_id into v_trust from fin.demo_site f limit 1;
      for r in select o.id from core.organisation o where o.name = 'Demo — Sister School' and o.account_id <> core.account_of_org(v_trust) loop
        perform core.account_move_org(r.id, core.account_of_org(v_trust), 'demo-link-combo --remove');
      end loop;
    end $$;
    select o.name, a.name as account from core.organisation o join core.institution_account a on a.id = o.account_id where o.id in ${DEMO_ORGS} order by 1;`);
  console.log("Removed. Demo organisations and their accounts now:");
  for (const r of out) console.log(`  ${r.name}  ->  ${r.account}`);
} else {
  const out = await sql(`
    do $$
    declare v_acc uuid; r record;
    begin
      select o.account_id into v_acc from public.university u join core.organisation o on o.id = u.org_id where u.slug = 'westbridge';
      if v_acc is null then raise exception 'Westbridge University not found'; end if;
      for r in select o.id from core.organisation o where o.id in ${DEMO_ORGS} and o.account_id <> v_acc loop
        perform core.account_move_org(r.id, v_acc, 'demo-link-combo');
      end loop;
    end $$;
    select a.name as account, string_agg(o.name, ', ' order by o.name) as orgs,
           (select string_agg(p.code, ', ' order by p.sort) from core.product p where core.account_subscribed(a.id, p.code)) as products
    from public.university u join core.organisation uo on uo.id = u.org_id join core.institution_account a on a.id = uo.account_id
    join core.organisation o on o.account_id = a.id where u.slug = 'westbridge' group by a.id, a.name;`);
  for (const r of out) console.log(`Account ${r.account}\n  organisations: ${r.orgs}\n  products: ${r.products}`);
}
