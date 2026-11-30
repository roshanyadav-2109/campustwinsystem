// Fee screens: (1) pure helpers (words, CSV), (2) every embedded select the pages use resolves in PostgREST.
// Run: node .test-fees.mjs   (needs .env.local with the service key; reads only, writes nothing)
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import ts from "typescript";
import { createClient } from "@supabase/supabase-js";

const rd = (f) => Object.fromEntries(readFileSync(new URL(f, import.meta.url), "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
const env = rd("./.env.local");

// helpers (strip the server-only and next imports so the file runs as plain JS)
const src = readFileSync(new URL("./src/lib/fees.ts", import.meta.url), "utf8")
  .replace(/^import .*$/gm, "")
  .replace(/export async function feeCtx[\s\S]*?\n}\n/, "");
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const H = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
assert.equal(H.inWords(12350.5), "Rupees Twelve Thousand Three Hundred and Fifty and Paise Fifty Only");
assert.equal(H.inWords(100000), "Rupees One Lakh Only");
assert.equal(H.inWords(0), "Rupees Zero Only");
assert.deepEqual(H.parseCsv('a,b\r\n"x, y",2\n'), [["a", "b"], ["x, y", "2"]]);
assert.equal(H.csvCell('he said "hi"'), '"he said ""hi"""');

// embedded selects, exactly as the pages write them
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false }, db: { schema: "fin" } });
const Q = {
  fee_head: "id, name, kind, account:account!fee_head_org_id_account_id_fkey(code, name)",
  fee_structure_line: "id, amount, split, head:fee_head!fee_structure_line_org_id_head_id_fkey(id, name, kind)",
  concession_rule: "id, name, kind, pct, flat, approval_needed, head:fee_head!concession_rule_org_id_head_id_fkey(name)",
  fine_rule: "id, name, mode, amount, grace_days, cap, head:fee_head!fine_rule_org_id_head_id_fkey(name)",
  fee_demand_line: "id, due_date, balance, paid, refunded, demand:fee_demand!fee_demand_line_org_id_demand_id_fkey(id, label, kind, status), head:fee_head!fee_demand_line_org_id_head_id_fkey(name, kind)",
  payer_concession: "id, status, rule:concession_rule!payer_concession_org_id_rule_id_fkey(name, pct, flat)",
  fee_demand: "id, label, gross, concession, net, due_date, payer:payer!fee_demand_org_id_payer_id_fkey(name, admission_no)",
  fee_cheque: "id, cheque_no, status, receipt:fee_receipt!fee_cheque_org_id_receipt_id_fkey(id, number, amount, payer:payer!fee_receipt_org_id_payer_id_fkey(name, admission_no))",
  fee_receipt: "id, number, payer:payer!fee_receipt_org_id_payer_id_fkey(name, admission_no)",
  fee_adjustment: "id, kind, payer:payer!fee_adjustment_org_id_payer_id_fkey(id, name, admission_no)",
  fee_receipt_alloc: "amount, reversed, line:fee_demand_line!fee_receipt_alloc_line_id_fkey(head:fee_head!fee_demand_line_org_id_head_id_fkey(name), demand:fee_demand!fee_demand_line_org_id_demand_id_fkey(label))",
};
for (const [t, sel] of Object.entries(Q)) {
  const { error } = await db.from(t).select(sel).limit(0);
  assert.equal(error, null, `${t}: ${error?.message}`);
}
console.log("fees ok");
