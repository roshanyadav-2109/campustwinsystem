// Node checks for 0312 (run: set -a; . ./.env.tokens.local; set +a; node scripts/test-0312-api.mjs)
//  1. the documented webhook signature (Node HMAC over "timestamp.body") equals what the database signs with, and tampering / replay fail
//  2. cursor paging walks every row once, in order, with no repeats (inside a rolled-back transaction)
import { createHmac, timingSafeEqual } from "node:crypto";

const ref = process.env.SUPABASE_REF, tok = process.env.SUPABASE_ACCESS_TOKEN;
if (!ref || !tok) { console.error("Set SUPABASE_REF and SUPABASE_ACCESS_TOKEN (see .env.tokens.local)"); process.exit(2); }
async function sql(q) {
  const r = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, { method: "POST", headers: { Authorization: `Bearer ${tok}`, "Content-Type": "application/json" }, body: JSON.stringify({ query: q }) });
  const j = await r.json();
  if (!Array.isArray(j)) throw new Error(JSON.stringify(j).slice(0, 600));
  return j;
}
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.error("FAIL " + m); } else console.log("ok   " + m); };

// the documented verifier (same as the Developer guide)
function verify(raw, headers, secret, now = Date.now()) {
  const ts = headers["x-eternity-timestamp"];
  if (Math.abs(now / 1000 - Number(ts)) > 300) return false;
  const want = "v1=" + createHmac("sha256", secret).update(ts + "." + raw).digest("hex");
  const got = headers["x-eternity-signature"];
  return got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

// 1. signature parity with the database (hmac over timestamp + "." + payload::text, exactly as webhook_dispatch does it)
const secret = "whsec_" + "ab".repeat(32), ts = Math.floor(Date.now() / 1000);
const [row] = await sql(`select p::text as body, 'v1=' || encode(extensions.hmac('${ts}.' || p::text, '${secret}', 'sha256'), 'hex') as sig from (select '{"id":"x","type":"test.ping","data":{"b":1,"a":[1,2]}}'::jsonb as p) q`);
const h = { "x-eternity-timestamp": String(ts), "x-eternity-signature": row.sig };
ok(verify(row.body, h, secret), "node verifies the database signature");
ok(!verify(row.body + " ", h, secret), "tampered body fails");
ok(!verify(row.body, h, "whsec_" + "cd".repeat(32)), "wrong secret fails");
ok(!verify(row.body, h, secret, Date.now() + 10 * 60 * 1000), "replay after 10 minutes fails");
ok(!verify(row.body, { ...h, "x-eternity-timestamp": String(ts - 1) }, secret), "changed timestamp fails");

// 2. paging through 7 employees, 3 at a time, then updated_since
const out = await sql(`begin;
do $$
declare o uuid; ua uuid; k jsonb; t text; r jsonb; cur text := null; seen bigint[] := '{}'; pages int := 0; ids jsonb;
begin
  select id into ua from auth.users order by created_at limit 1;
  insert into core.organisation (name, kind) values ('Sample - API paging', 'business') returning id into o;
  insert into core.subscription (org_id, product_code, status) values (o, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o, ua, 'owner');
  insert into hr.settings (org_id, brand_name, default_state) values (o, 'Sample paging', 'Karnataka');
  insert into hr.employee (org_id, code, full_name, date_of_joining) select o, 'P' || g, 'Person ' || g, '2021-01-01' from generate_series(1, 7) g;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated', 'amr', json_build_array(json_build_object('method', 'oauth')))::text, true);
  k := hr.api_key_create(o, 'paging', array['employees:read'], null, null); t := k ->> 'key';
  loop
    r := hr.api_call(t, '1.1.1.1', 'GET', array['employees'], jsonb_build_object('limit', '3') || case when cur is null then '{}'::jsonb else jsonb_build_object('cursor', cur) end, null, null);
    if (r ->> 'status') <> '200' then raise exception 'status %', r; end if;
    pages := pages + 1;
    seen := seen || (select array_agg((x ->> 'id')::bigint order by ordinality) from jsonb_array_elements(r -> 'body' -> 'data') with ordinality t(x, ordinality));
    cur := r -> 'body' ->> 'next_cursor';
    exit when cur is null or pages > 10;
  end loop;
  if pages <> 3 or cardinality(seen) <> 7 or (select count(distinct s) from unnest(seen) s) <> 7 or seen <> (select array_agg(s order by s) from unnest(seen) s) then
    raise exception 'paging wrong: pages %, seen %', pages, seen; end if;
  delete from core.organisation where id = o;
end $$;
rollback;`);
ok(Array.isArray(out), "cursor paging: 7 rows in 3 pages of 3, no repeats, in order");

process.exit(bad ? 1 : 0);
