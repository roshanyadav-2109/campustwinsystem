"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fr } from "@/lib/time";
import type { ActionResult } from "@/components/action-form";

// Payroll actions. They run in the signed-in session; the database functions
// decide what is allowed and repeat every role check.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const intOrNull = (s: string) => (s && /^\d+$/.test(s) ? Number(s) : null);
const numOrNull = (s: string) => (s !== "" && Number.isFinite(Number(s)) ? Number(s) : null);
const isMonth = (s: string) => /^\d{4}-\d{2}$/.test(s);
const done = (ok: string, go?: string): ActionResult => { revalidatePath("/", "layout"); return { ok, go }; };
const fail = (e: { message: string }): ActionResult => ({ error: fr(e.message) });

async function call(fn: string, args: Record<string, unknown>, ok: string, go?: string): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc(fn, args);
  return error ? fail(error) : done(ok, go);
}

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const addDays = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
// A new run is calculated straight away when the organisation is small enough for one call (the run
// page calculates a big one in ranges with progress). If that fails, the run page still offers Calculate.
async function startedRun(db: Awaited<ReturnType<typeof getCtx>>["db"], orgId: string, run: number): Promise<ActionResult> {
  const { count } = await db.from("employee").select("id", { count: "exact", head: true }).eq("org_id", orgId);
  if ((count ?? 0) <= 600) {
    const { data, error } = await loose(db).rpc("calculate_run", { p_run: run, p_from_id: null, p_to_id: null });
    if (!error) return done(`${data?.employees ?? 0} payslips made. Check them, then submit.`, `/payroll/${run}`);
  }
  return done("Started.", `/payroll/${run}`);
}

export async function createRun(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const freq = str(f, "frequency") || "monthly";
  if (freq === "monthly") {
    const m = str(f, "month");
    if (!isMonth(m)) return { error: "Choose the month." };
    const { data, error } = await loose(db).rpc("create_run", { p_org: org.id, p_month: m + "-01", p_location_ids: null, p_note: str(f, "note") || null });
    return error ? fail(error) : startedRun(db, org.id, Number(data));
  }
  const start = str(f, "start");
  if (!["weekly", "fortnightly", "semi_monthly"].includes(freq)) return { error: "Choose how often people are paid." };
  if (!isDate(start)) return { error: "Choose the first day of the period." };
  let end: string;
  if (freq === "weekly") end = addDays(start, 6);
  else if (freq === "fortnightly") end = addDays(start, 13);
  else {
    const day = Number(start.slice(8, 10));
    if (day === 1) end = start.slice(0, 8) + "15";
    else if (day === 16) { const x = new Date(start + "T00:00:00Z"); end = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).toISOString().slice(0, 10); }
    else return { error: "Choose the 1st or the 16th." };
  }
  const { data, error } = await loose(db).rpc("create_period_run", { p_org: org.id, p_frequency: freq, p_start: start, p_end: end, p_location_ids: null, p_note: str(f, "note") || null });
  return error ? fail(error) : startedRun(db, org.id, Number(data));
}
// Exchange rate (rupees for one unit) of a run, for people paid in another currency.
export async function setRunFx(_: ActionResult, f: FormData): Promise<ActionResult> {
  const rate = numOrNull(str(f, "rate"));
  if (rate === null || rate <= 0) return { error: "Enter the rate: rupees for one unit of the currency." };
  return call("set_run_fx", { p_run: intOrNull(str(f, "run")), p_currency: str(f, "currency"), p_rate: rate, p_note: str(f, "note") || null }, "Rate saved. Press Calculate again.");
}
// Per person: pay frequency, pay currency, fixed rate, and the ESI disability flag.
export async function savePayOption(_: ActionResult, f: FormData): Promise<ActionResult> {
  const fx = str(f, "fx");
  return call("set_pay_option", {
    p_employee: intOrNull(str(f, "employee")), p_currency: str(f, "currency").toUpperCase() || "INR", p_frequency: str(f, "frequency") || null,
    p_fx_override: fx === "" ? null : numOrNull(fx), p_esi_disability: f.get("esi_disability") === "on",
  }, "Saved.");
}
export const saveStructureFrequency = async (_: ActionResult, f: FormData) =>
  call("set_structure_frequency", { p_structure: intOrNull(str(f, "structure")), p_frequency: str(f, "frequency") }, "Saved.");
export async function calculateRun(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { data, error } = await loose(db).rpc("calculate_run", { p_run: intOrNull(str(f, "run")), p_from_id: intOrNull(str(f, "from")), p_to_id: intOrNull(str(f, "to")) });
  return error ? fail(error) : done(`Calculated ${data?.employees ?? 0} payslips.`);
}
// A big run is calculated in id ranges (each call stays well inside the database time limit); the page loops over the ranges and shows progress.
export async function calculateRunRange(run: number, from: number | null, to: number | null): Promise<{ error?: string; employees?: number }> {
  const { db } = await getCtx();
  if (!Number.isInteger(run) || (from !== null && !Number.isInteger(from)) || (to !== null && !Number.isInteger(to))) return { error: "Check the run." };
  const { data, error } = await loose(db).rpc("calculate_run", { p_run: run, p_from_id: from, p_to_id: to });
  if (error) return { error: fr(error.message) };
  return { employees: Number((data as { employees?: number } | null)?.employees ?? 0) };
}
export async function runRanges(run: number): Promise<[number | null, number | null][]> {
  const { db } = await getCtx();
  const { data } = await loose(db).rpc("run_ranges", { p_run: run, p_size: 250 });
  return Array.isArray(data) ? (data as [number | null, number | null][]) : [];
}
export const submitRun = async (_: ActionResult, f: FormData) => call("submit_run", { p_run: intOrNull(str(f, "run")) }, "Submitted for approval.");
export const approveRun = async (_: ActionResult, f: FormData) => call("approve_run", { p_run: intOrNull(str(f, "run")) }, "Approved. Staff can now see their payslips.");
export const sendBackRun = async (_: ActionResult, f: FormData) => call("send_back_run", { p_run: intOrNull(str(f, "run")), p_note: str(f, "note") || null }, "Sent back.");
export const markPaid = async (_: ActionResult, f: FormData) => call("mark_paid", { p_run: intOrNull(str(f, "run")), p_ref: str(f, "ref") || null }, "Marked paid.");
export const reverseRun = async (_: ActionResult, f: FormData) => call("reverse_run", { p_run: intOrNull(str(f, "run")), p_reason: str(f, "reason") }, "Salary cancelled.", "/payroll");
export const deleteRun = async (_: ActionResult, f: FormData) => call("delete_run", { p_run: intOrNull(str(f, "run")) }, "Deleted.", "/payroll");

export async function seedDefaults(): Promise<ActionResult> {
  const { org } = await getCtx();
  return call("seed_pay_defaults", { p_org: org.id }, "Standard components and structures added.");
}
export async function saveSetting(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org, db } = await getCtx();
  // The wage rule changes only when a second person approves: a different value becomes a request.
  const { data: cur } = await loose(db).from("payroll_setting").select("wage_floor_percent").eq("org_id", org.id).maybeSingle();
  const wanted = numOrNull(str(f, "wage_floor_percent"));
  const current = cur ? Number((cur as { wage_floor_percent: number }).wage_floor_percent) : 50;
  let asked = false;
  if (wanted !== null && wanted !== current) {
    const { error } = await loose(db).rpc("request_wage_rule", { p_org: org.id, p_percent: wanted, p_note: null });
    if (error) return { error: fr(error.message) };
    asked = true;
  }
  const saved = await call("save_pay_setting", { p_org: org.id, p_data: {
    days_basis: str(f, "days_basis"), attendance_mode: str(f, "attendance_mode"), wage_floor_percent: current,
    early_calc_day: intOrNull(str(f, "early_calc_day")),
    encash_divisor: intOrNull(str(f, "encash_divisor")) ?? 30, arrears_months: intOrNull(str(f, "arrears_months")) ?? 12,
    debit_bank: str(f, "debit_bank"), debit_account: str(f, "debit_account"), payslip_note: str(f, "payslip_note") } }, "Settings saved.");
  if (saved?.error || !asked) return saved;
  return done("Settings saved. The new wage rule waits for a second person (the HR Head or the account owner) to approve it.");
}
export async function decideWageRule(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("decide_wage_rule", { p_id: intOrNull(str(f, "id")), p_approve: f.get("approve") === "yes" });
  return error ? { error: fr(error.message) } : done(f.get("approve") === "yes" ? "Wage rule changed." : "Request turned down.");
}
export async function saveComponent(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  const yes = (k: string) => f.get(k) === "on";
  return call("save_component", { p_org: org.id, p_data: {
    id: intOrNull(str(f, "id")), code: str(f, "code"), name: str(f, "name"), kind: str(f, "kind"), role: str(f, "role") || null,
    taxable: yes("taxable"), pf_wage: yes("pf_wage"), esi_wage: yes("esi_wage"), code_wage: yes("code_wage"), prorate: yes("prorate"),
    active: true, sort: intOrNull(str(f, "sort")) ?? 100 } }, "Component saved.");
}
export async function saveStructure(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  const comps = f.getAll("component").map(String), calcs = f.getAll("calc").map(String), pofs = f.getAll("percent_of").map(String), vals = f.getAll("value").map(String);
  const lines = comps.map((c, i) => ({ component_id: intOrNull(c), calc: calcs[i], percent_of: calcs[i] === "percent" ? pofs[i] : null, value: numOrNull(vals[i]) ?? 0 })).filter((l) => l.component_id);
  return call("save_structure", { p_org: org.id, p_id: intOrNull(str(f, "id")), p_name: str(f, "name"), p_description: str(f, "description"), p_lines: lines }, "Structure saved.");
}
export async function addScale(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return call("add_scale", { p_org: org.id, p_name: str(f, "name") }, "Pay scale added.");
}
export async function saveMatrix(_: ActionResult, f: FormData): Promise<ActionResult> {
  // one line per cell: level, cell, amount
  const rows = str(f, "rows").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => l.split(/[\s,]+/));
  const bad = rows.find((r) => r.length < 3 || r.slice(0, 3).some((x) => !Number.isFinite(Number(x))));
  if (bad || !rows.length) return { error: "Give one line per cell: level, cell, amount." };
  return call("save_matrix", { p_scale: intOrNull(str(f, "scale")), p_from: str(f, "from"), p_rows: rows.map((r) => ({ level: Number(r[0]), cell: Number(r[1]), amount: Number(r[2]) })) }, "Pay matrix saved.");
}
export async function addDa(_: ActionResult, f: FormData): Promise<ActionResult> {
  return call("add_da_rate", { p_scale: intOrNull(str(f, "scale")), p_from: str(f, "from"), p_percent: numOrNull(str(f, "percent")), p_note: str(f, "note") || null }, "DA rate added. Months already paid get arrears in the next run.");
}
export async function assignPay(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const basis = str(f, "basis") || "month";
  if (basis !== "month") return call("set_work_rate", { p_employee: intOrNull(str(f, "employee")), p_from: str(f, "from"), p_basis: basis, p_rate: numOrNull(str(f, "rate")), p_note: str(f, "note") || null }, "Pay saved.");
  const comps = f.getAll("ov_component").map(String), amts = f.getAll("ov_amount").map(String);
  const lines = comps.map((c, i) => ({ component_id: intOrNull(c), amount: numOrNull(amts[i] ?? "") })).filter((l) => l.component_id && l.amount !== null);
  const { data, error } = await loose(db).rpc("assign_pay", {
    p_employee: intOrNull(str(f, "employee")), p_from: str(f, "from"), p_structure: intOrNull(str(f, "structure")), p_gross: numOrNull(str(f, "gross")),
    p_ctc: numOrNull(str(f, "ctc")), p_scale: intOrNull(str(f, "scale")), p_level: intOrNull(str(f, "level")), p_cell: intOrNull(str(f, "cell")),
    p_lines: lines, p_note: str(f, "note") || null });
  if (error) return fail(error);
  const extra = [data?.wage_ok === false ? `Warning: basic and DA are only ${data.wage_pct}% of pay (labour-code wage test).` : "",
    data?.arrears_months ? `Arrears will be added in the next run for ${data.arrears_months} month(s) already paid.` : ""].filter(Boolean).join(" ");
  return done(("Pay saved. " + extra).trim());
}
/** This month's pay: only the people whose line changed. The database checks the role, own pay and a month already sent. */
export async function saveWork(month: string, rows: { employee_id: number; qty?: number | null; amount?: number | null; note: string }[]): Promise<ActionResult> {
  const { db, org } = await getCtx();
  if (!isDate(month) || !Array.isArray(rows) || !rows.length) return { error: "Nothing has changed." };
  const { error } = await loose(db).rpc("work_save", { p_org: org.id, p_month: month, p_rows: rows });
  return error ? fail(error) : done("Saved.");
}
export async function addOneTime(_: ActionResult, f: FormData): Promise<ActionResult> {
  return call("add_one_time", { p_employee: intOrNull(str(f, "employee")), p_month: str(f, "month") + "-01", p_component: intOrNull(str(f, "component")),
    p_qty: numOrNull(str(f, "qty")) ?? 1, p_unit: numOrNull(str(f, "unit")), p_note: str(f, "note") || null }, "Added.");
}
export const removeOneTime = async (_: ActionResult, f: FormData) => call("remove_one_time", { p_id: intOrNull(str(f, "id")) }, "Removed.");
export const holdSalary = async (_: ActionResult, f: FormData) => call("hold_salary", { p_employee: intOrNull(str(f, "employee")), p_from_month: str(f, "month") + "-01", p_reason: str(f, "reason") }, "Salary put on hold.");
export const releaseSalary = async (_: ActionResult, f: FormData) => call("release_salary", { p_hold: intOrNull(str(f, "id")) }, "Salary released.");
export async function setLop(_: ActionResult, f: FormData): Promise<ActionResult> {
  const d = numOrNull(str(f, "days"));
  return call("set_lop", { p_employee: intOrNull(str(f, "employee")), p_month: str(f, "month") + "-01", p_days: d, p_reason: str(f, "reason") || "Set by hand" }, d === null ? "Unpaid days cleared." : "Unpaid days saved.");
}
export async function saveIds(_: ActionResult, f: FormData): Promise<ActionResult> {
  const yes = (k: string) => f.get(k) === "on";
  return call("payroll_save_ids", { p_employee: intOrNull(str(f, "employee")), p_data: {
    uan: str(f, "uan"), esi_ip: str(f, "esi_ip"), pf_applicable: yes("pf"), esi_applicable: yes("esi"), pt_applicable: yes("pt"), gratuity_applicable: yes("gratuity") } }, "Saved.");
}

// The Statutory details grid's one Save: only rows that changed are sent ("ids:<id>" for UAN, ESI
// number and schemes; "opt:<id>" for pay options). Each row is checked by the same database rules
// as a single save; rows that fail are named and keep what was typed.
export async function savePeopleMany(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const keys = str(f, "changed").split(",").map((k) => /^(ids|opt):(\d{1,18})$/.exec(k)).filter((m): m is RegExpExecArray => !!m);
  if (!keys.length) return { error: "Nothing has changed." };
  const name = (id: string) => str(f, `n.${id}`) || "Staff member";
  const v = (k: string, id: string) => str(f, `${k}.${id}`);
  const on = (k: string, id: string) => f.get(`${k}.${id}`) === "on";
  const rows = new Map<string, { employee: string; ids?: Record<string, unknown>; opt?: Record<string, unknown> }>();
  const bad: string[] = [];
  for (const [, group, id] of keys) {
    const row = rows.get(id) ?? { employee: id };
    if (group === "ids") {
      row.ids = { uan: v("uan", id), esi_ip: v("esi_ip", id), pf_applicable: on("pf", id), esi_applicable: on("esi", id), pt_applicable: on("pt", id), gratuity_applicable: on("gratuity", id) };
    } else {
      const fx = v("fx", id);
      if (fx !== "" && numOrNull(fx) === null) { bad.push(`${name(id)}: the fixed rate must be a number`); continue; }
      row.opt = { currency: v("currency", id).toUpperCase() || "INR", frequency: v("frequency", id), fx, esi_disability: on("esi_disability", id) };
    }
    rows.set(id, row);
  }
  let done = 0;
  const list = [...rows.values()].filter((r) => r.ids || r.opt);
  if (list.length) {
    if (list.length > 300) return { error: "Save up to 300 people at a time." };
    const { data, error } = await loose(db).rpc("payroll_save_many", { p_rows: list });
    if (error) return fail(error);
    const r = data as { done: number; failed: { employee: number | null; error: string }[] };
    done = r.done;
    for (const x of r.failed) bad.push(`${x.employee ? name(String(x.employee)) : "A row"}: ${fr(x.error)}`);
  }
  if (done) revalidatePath("/", "layout");
  const ok = done ? `Saved ${done} ${done === 1 ? "person" : "people"}.` : undefined;
  if (!bad.length) return { ok };
  return { ok, error: `Not saved, fix and save again: ${bad.slice(0, 5).join("; ")}${bad.length > 5 ? `; and ${bad.length - 5} more` : ""}.` };
}
