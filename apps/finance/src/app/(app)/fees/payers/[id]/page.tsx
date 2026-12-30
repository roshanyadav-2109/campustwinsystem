import Link from "next/link";
import { notFound } from "next/navigation";
import { feeCtx, MODE_LABEL, campusCatalog, ruleValue } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { amt, fmtDate, inr, todayIST, fyOf } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputBase, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, linkCls, Kpi, kpiStrip } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { assignConcession, endConcession, addCharge, waive, refund, cancelReceipt, applyAdvance, billJoiner, setFamily } from "../../actions";
import { PayerLastSections } from "./last-sections";
import { PayerExtraSections } from "./extra-sections";
import { DetailsForm } from "@/components/import/details-form";

export const metadata = { title: "Student" };

type Line = { id: number; due_date: string; balance: number; paid: number; refunded: number; demand: { id: number; label: string; kind: string; status: string }; head: { name: string; kind: string } };

export default async function Payer({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await feeCtx("read");
  const { db, org, caps } = ctx;
  const { id: raw } = await params;
  if (!/^\d+$/.test(raw)) notFound();
  const id = Number(raw), l = loose(db);
  const { data: p } = await l.from("payer").select("*").eq("org_id", org.id).eq("id", id).maybeSingle();
  if (!p) notFound();
  const [lines, stmt, recs, pcs, rules, heads, cash, structs, trs, sumr, billedR] = await Promise.all([
    l.from("fee_demand_line").select("id, due_date, balance, paid, refunded, demand:fee_demand!fee_demand_line_org_id_demand_id_fkey(id, label, kind, status), head:fee_head!fee_demand_line_org_id_head_id_fkey(name, kind)").eq("payer_id", id).order("due_date").limit(400),
    caps.all ? l.rpc("fee_payer_statement", { p_org: org.id, p_payer: id }) : Promise.resolve({ data: [] }),
    l.from("fee_receipt").select("id, number, receipt_date, amount, mode, status, advance").eq("payer_id", id).order("id", { ascending: false }).limit(30),
    l.from("payer_concession").select("id, status, is_auto, rule:concession_rule!payer_concession_org_id_rule_id_fkey(name, pct, flat, per_year)").eq("payer_id", id),
    caps.setup ? l.from("concession_rule").select("id, name").eq("org_id", org.id).eq("active", true).order("name") : Promise.resolve({ data: [] }),
    caps.setup ? l.from("fee_head").select("id, name, kind").eq("org_id", org.id).eq("active", true).order("name") : Promise.resolve({ data: [] }),
    db.from("account").select("id, code, name").eq("org_id", org.id).eq("is_group", false).eq("active", true).in("account_type", ["bank", "cash"]).order("code"),
    caps.setup ? l.from("fee_structure").select("id, name, fy, class_key").eq("org_id", org.id).eq("active", true).order("fy", { ascending: false }).order("name").limit(200) : Promise.resolve({ data: [] }),
    caps.all ? l.from("fee_transfer").select("id, effective, from_class, to_class, prorate, fraction, cancelled_amount, billed_amount, credit_not_paid, reason").eq("payer_id", id).order("id", { ascending: false }).limit(20) : Promise.resolve({ data: [] }),
    p.status === "left" && caps.all ? l.rpc("payer_left_summary", { p_org: org.id, p_payer: id }) : Promise.resolve({ data: null }),
    l.from("fee_demand").select("id").eq("payer_id", id).neq("status", "cancelled").limit(1),
  ]);
  const all = (lines.data ?? []) as Line[];
  // what the earlier software held and we have no field for; row rules decide which of it this person sees
  const { data: det } = await l.from("payer_detail").select("id, heading, value").eq("org_id", org.id).eq("payer_id", id).order("id").limit(400);
  const details = (det ?? []) as { id: number; heading: string; value: string }[];
  const open = all.filter((x) => Number(x.balance) > 0 && x.demand.status === "open");
  const owed = open.reduce((s, x) => s + Number(x.balance), 0);
  const adv = ((recs.data ?? []) as { advance: number; status: string }[]).filter((r) => r.status === "posted").reduce((s, r) => s + Number(r.advance), 0);
  const deposits = all.filter((x) => x.head.kind === "deposit" && Number(x.paid) - Number(x.refunded) > 0);
  const demandIds = [...new Map(open.map((x) => [x.demand.id, x.demand.label])).entries()];
  const accts = (cash.data ?? []) as { id: number; code: string; name: string }[];
  const campus = p.campus_school_id ? (await campusCatalog(org.id)).find((c) => c.id === p.campus_school_id) ?? null : null;
  const today = todayIST(), fyNow = fyOf(today).label;
  const fyChoices = [0, 1, 2].map((k) => { const y = Number(fyNow.slice(0, 4)) - k; return `${y}-${String((y + 1) % 100).padStart(2, "0")}`; });
  const stmtRows = (stmt.data ?? []) as { date: string; voucher: string; narration: string; debit: number; credit: number; balance: number }[];

  return (
    <div>
      <PageHeader face={p.id} title={p.name} sub={`${p.status === "left" ? "Left. " : ""}Admission no ${p.admission_no}${p.class_key ? `, ${campus?.higher_ed ? "batch" : "class"} ${p.class_key}${p.section ? " " + p.section : ""}` : ""}${campus ? `, ${campus.name}` : ""}${p.guardian_name ? `, ${p.guardian_name}` : ""}${p.phone ? `, ${p.phone}` : ""}`}>
        <Link href="/fees/payers" className={btnGhost}>All students</Link>
        {caps.all && <Link href={`/print/fee-statement/${id}`} className={btnGhost}>Print statement</Link>}
        {caps.collect && <Link href={`/fees/collect?payer=${id}`} className={btnPrimary}>Collect</Link>}
      </PageHeader>
      <div className={kpiStrip}>
        <Kpi label="Due now" value={inr(owed)} />
        <Kpi label="Advance held" value={inr(adv)} />
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Section title="Open dues" flush>
          {open.length ? (
            <Table head={[{ label: "Bill" }, { label: "Type of fee" }, { label: "Due" }, { label: "Balance", right: true }]}>
              {open.map((x) => <tr key={x.id}><td className={td}>{x.demand.label}</td><td className={td}>{x.head.name}</td><td className={td}>{fmtDate(x.due_date)}</td><td className={`${td} text-right tabular-nums`}>{amt(x.balance)}</td></tr>)}
            </Table>
          ) : <Empty>Nothing is due.</Empty>}
          {adv > 0 && caps.collect && open.length > 0 && (
            <ActionForm action={applyAdvance} className="border-t border-cx-line p-4"><input type="hidden" name="payer_id" value={id} /><Submit className={btnGhost} pending="Applying">Use the advance against these dues</Submit></ActionForm>
          )}
        </Section>
        <Section title="Receipts" flush>
          {(recs.data ?? []).length ? (
            <Table head={[{ label: "Receipt" }, { label: "Date" }, { label: "How paid" }, { label: "Amount", right: true }, { label: "" }]}>
              {(recs.data as { id: number; number: string; receipt_date: string; amount: number; mode: string; status: string }[]).map((r) => (
                <tr key={r.id}><td className={td}><Link href={`/print/receipt/${r.id}`} className={linkCls}>{r.number}</Link>{r.status !== "posted" ? ` (${r.status})` : ""}</td><td className={td}>{fmtDate(r.receipt_date)}</td><td className={td}>{MODE_LABEL[r.mode] ?? r.mode}</td><td className={`${td} text-right tabular-nums`}>{amt(r.amount)}</td>
                  <td className={`${td} text-right`}>
                    {r.status === "posted" && caps.collect && (
                      <details><summary className={`${btnQuiet} cursor-pointer`}>Cancel</summary>
                        <ActionForm action={cancelReceipt} className="mt-2 flex gap-2"><input type="hidden" name="id" value={r.id} /><input name="reason" placeholder="Reason" className={`${inputCls} w-40`} required /><Submit className={btnGhost} pending="Sending">Send for approval</Submit></ActionForm>
                      </details>
                    )}
                  </td></tr>
              ))}
            </Table>
          ) : <Empty>No receipts yet.</Empty>}
        </Section>
      </div>

      {details.length > 0 && <DetailsForm payerId={id} rows={details} canEdit={caps.setup && !ctx.readOnly} />}

      {(caps.setup || caps.collect) && (
        <div className="mt-4 grid items-start gap-4 xl:grid-cols-3">
          {caps.setup && (
            <Section title="Discounts">
              <ul className="mb-3 space-y-1 text-[13.5px]">
                {((pcs.data ?? []) as { id: number; status: string; is_auto: boolean; rule: { name: string; pct: number | null; flat: number | null; per_year: number | null } }[]).map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-2"><span>{c.rule.name} ({ruleValue(c.rule, "")}){c.is_auto ? ", automatic" : ""}{c.status === "ended" ? ", ended" : ""}</span>
                    {c.status === "approved" && <ActionForm action={endConcession}><input type="hidden" name="id" value={c.id} /><Submit className={btnQuiet} pending="Ending">End</Submit></ActionForm>}</li>
                ))}
                {!(pcs.data ?? []).length && <li className="text-cx-muted">None.</li>}
              </ul>
              <ActionForm action={assignConcession} reset className="grid gap-2">
                <input type="hidden" name="payer_id" value={id} />
                <label className={labelCls} htmlFor="pc-rule">Give a discount (applies to bills made after approval)</label>
                <select id="pc-rule" name="rule_id" className={inputCls} required><option value="">Choose</option>{((rules.data ?? []) as { id: number; name: string }[]).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
                <input name="note" placeholder="Note" className={inputCls} />
                <div><Submit className={btnPrimary} pending="Saving">Give</Submit></div>
              </ActionForm>
            </Section>
          )}
          {caps.setup && demandIds.length > 0 && (
            <Section title="Remove an amount" desc="A second person must approve. Then do this again to finish.">
              <ActionForm action={waive} reset className="grid gap-2">
                <select name="demand_id" aria-label="Bill" className={inputCls} required>{demandIds.map(([i, label]) => <option key={i} value={i}>{label}</option>)}</select>
                <input name="amount" inputMode="decimal" placeholder="Amount" className={inputCls} required />
                <input name="reason" placeholder="Reason" className={inputCls} required />
                <div><Submit className={btnPrimary} pending="Sending">Remove fee</Submit></div>
              </ActionForm>
            </Section>
          )}
          {caps.setup && (adv > 0 || deposits.length > 0) && (
            <Section title="Refund" desc="A second person must approve. Then do this again to finish.">
              <ActionForm action={refund} reset className="grid gap-2">
                <input type="hidden" name="payer_id" value={id} />
                <select name="line_id" aria-label="What to refund" className={inputCls}>
                  {adv > 0 && <option value="">Advance held ({amt(adv)})</option>}
                  {deposits.map((d) => <option key={d.id} value={d.id}>{d.head.name}, held {amt(Number(d.paid) - Number(d.refunded))}</option>)}
                </select>
                <input name="amount" inputMode="decimal" placeholder="Amount" className={inputCls} required />
                {ctx.books && <select name="account_id" aria-label="Paid from" className={inputCls} required><option value="">Paid from</option>{accts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select>}
                <input name="reason" placeholder="Reason" className={inputCls} required />
                <div><Submit className={btnPrimary} pending="Sending">Refund</Submit></div>
              </ActionForm>
            </Section>
          )}
          {caps.setup && (
            <Section title="Add a charge">
              <ActionForm action={addCharge} reset className="grid gap-2">
                <input type="hidden" name="payer_id" value={id} />
                <select name="head_id" aria-label="Type of fee" className={inputCls} required><option value="">Head</option>{((heads.data ?? []) as { id: number; name: string; kind: string }[]).filter((h) => h.kind !== "deposit").map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select>
                <input name="amount" inputMode="decimal" placeholder="Amount" className={inputCls} required />
                <input name="label" placeholder="Description (optional)" className={inputCls} />
                <div><Submit className={btnPrimary} pending="Adding">Add charge</Submit></div>
              </ActionForm>
            </Section>
          )}
        </div>
      )}

      <div className="mt-4 grid items-start gap-4 xl:grid-cols-3">
        <Section title="Tuition fee certificate" desc="Tuition paid in a financial year, for income tax (section 80C).">
          <form action={`/print/tuition-certificate/${id}`} className="flex flex-wrap items-center gap-2">
            <select name="fy" defaultValue={fyNow} aria-label="Financial year" className={`${inputBase} w-auto`}>{fyChoices.map((y) => <option key={y} value={y}>{y}</option>)}</select>
            <button className={btnGhost}>Open certificate</button>
          </form>
        </Section>
        {caps.setup && p.status === "active" && (
          <Section title="Joined mid-year" desc="Bills the instalments already raised this year. Instalments over before the joining day are left out; one-time fees are billed once.">
            <ActionForm action={billJoiner} className="grid gap-2">
              <input type="hidden" name="payer_id" value={id} />
              <div className="grid grid-cols-2 gap-2">
                <div><label className={labelCls} htmlFor="j-on">Joining day</label><input id="j-on" name="joined_on" type="date" defaultValue={p.joined_on ?? today} max={today} required className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="j-gr">Days to pay</label><input id="j-gr" name="grace" inputMode="numeric" defaultValue="15" className={inputCls} /></div>
              </div>
              <select required name="mode" aria-label="Joining instalment" className={inputCls}><option value="prorata">Joining instalment pro-rata (days left in it)</option><option value="full">Joining instalment in full</option></select>
              <div><Submit className={btnPrimary} pending="Billing">Bill</Submit></div>
            </ActionForm>
          </Section>
        )}
        {caps.setup && !p.campus_student_id && (
          <Section title="Family" desc="For automatic sibling and staff-ward discounts.">
            <ActionForm action={setFamily} className="grid gap-2">
              <input type="hidden" name="payer_id" value={id} />
              <div><label className={labelCls} htmlFor="f-rank">Sibling order (1 for the eldest)</label><input id="f-rank" name="sibling_rank" inputMode="numeric" defaultValue={p.sibling_rank ?? ""} className={inputCls} /></div>
              <label className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="staff_ward" defaultChecked={!!p.staff_ward} /> Ward of a staff member</label>
              <div><Submit className={btnGhost} pending="Saving">Save</Submit></div>
            </ActionForm>
          </Section>
        )}
      </div>

      {caps.setup && (
        <PayerLastSections books={ctx.books} p={p} structures={(structs.data ?? []) as { id: number; name: string; fy: string; class_key: string }[]} accts={accts} summary={(sumr.data ?? null) as { due: number; advance: number; deposits: number } | null}
          transfers={(trs.data ?? []) as never[]} today={today} billed={((billedR.data ?? []) as unknown[]).length > 0} fromCampus={!!p.campus_student_id} />
      )}

      <PayerExtraSections payerId={id} higherEdCampus={campus ? campus.higher_ed : null} fromCampus={!!p.campus_student_id} openDemands={demandIds} />

      {caps.all && (
        <div className="mt-4">
          <Section title="Account" desc="Positive balance: they owe." flush>
            {stmtRows.length ? (
              <Table head={[{ label: "Date" }, { label: "Entry" }, { label: "Details" }, { label: "Debit", right: true }, { label: "Credit", right: true }, { label: "Balance", right: true }]}>
                {stmtRows.map((r, i) => <tr key={i}><td className={td}>{fmtDate(r.date)}</td><td className={td}>{r.voucher}</td><td className={td}>{r.narration}</td><td className={`${td} text-right tabular-nums`}>{amt(r.debit, true)}</td><td className={`${td} text-right tabular-nums`}>{amt(r.credit, true)}</td><td className={`${td} text-right tabular-nums`}>{amt(r.balance)}</td></tr>)}
              </Table>
            ) : <Empty>No entries yet.</Empty>}
          </Section>
        </div>
      )}
    </div>
  );
}
