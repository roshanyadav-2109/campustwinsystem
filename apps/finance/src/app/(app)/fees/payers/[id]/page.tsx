import Link from "next/link";
import { notFound } from "next/navigation";
import { feeCtx, MODE_LABEL } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { amt, fmtDate, inr, todayIST } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, linkCls, Kpi, kpiStrip } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { assignConcession, endConcession, addCharge, waive, refund, cancelReceipt, applyAdvance } from "../../actions";
import { PayerLastSections } from "./last-sections";

export const metadata = { title: "Payer" };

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
    l.from("payer_concession").select("id, status, rule:concession_rule!payer_concession_org_id_rule_id_fkey(name, pct, flat)").eq("payer_id", id),
    caps.setup ? l.from("concession_rule").select("id, name").eq("org_id", org.id).eq("active", true).order("name") : Promise.resolve({ data: [] }),
    caps.setup ? l.from("fee_head").select("id, name, kind").eq("org_id", org.id).eq("active", true).order("name") : Promise.resolve({ data: [] }),
    db.from("account").select("id, code, name").eq("org_id", org.id).eq("is_group", false).eq("active", true).in("account_type", ["bank", "cash"]).order("code"),
    caps.setup ? l.from("fee_structure").select("id, name, fy, class_key").eq("org_id", org.id).eq("active", true).order("fy", { ascending: false }).order("name").limit(200) : Promise.resolve({ data: [] }),
    caps.all ? l.from("fee_transfer").select("id, effective, from_class, to_class, prorate, fraction, cancelled_amount, billed_amount, credit_not_paid, reason").eq("payer_id", id).order("id", { ascending: false }).limit(20) : Promise.resolve({ data: [] }),
    p.status === "left" && caps.all ? l.rpc("payer_left_summary", { p_org: org.id, p_payer: id }) : Promise.resolve({ data: null }),
    l.from("fee_demand").select("id").eq("payer_id", id).neq("status", "cancelled").limit(1),
  ]);
  const all = (lines.data ?? []) as Line[];
  const open = all.filter((x) => Number(x.balance) > 0 && x.demand.status === "open");
  const owed = open.reduce((s, x) => s + Number(x.balance), 0);
  const adv = ((recs.data ?? []) as { advance: number; status: string }[]).filter((r) => r.status === "posted").reduce((s, r) => s + Number(r.advance), 0);
  const deposits = all.filter((x) => x.head.kind === "deposit" && Number(x.paid) - Number(x.refunded) > 0);
  const demandIds = [...new Map(open.map((x) => [x.demand.id, x.demand.label])).entries()];
  const accts = (cash.data ?? []) as { id: number; code: string; name: string }[];
  const stmtRows = (stmt.data ?? []) as { date: string; voucher: string; narration: string; debit: number; credit: number; balance: number }[];

  return (
    <div>
      <PageHeader title={p.name} sub={`${p.status === "left" ? "Left. " : ""}Admission no ${p.admission_no}${p.class_key ? `, class ${p.class_key}${p.section ? " " + p.section : ""}` : ""}${p.guardian_name ? `, guardian ${p.guardian_name}` : ""}${p.phone ? `, ${p.phone}` : ""}`}>
        <Link href="/fees/payers" className={btnGhost}>All payers</Link>
        {caps.all && <Link href={`/print/fee-statement/${id}`} className={btnGhost}>Print statement</Link>}
        {caps.collect && <Link href={`/fees/collect?payer=${id}`} className={btnPrimary}>Collect</Link>}
      </PageHeader>
      <div className={kpiStrip}>
        <Kpi label="Due now" value={inr(owed)} sub={`${open.length} lines`} />
        <Kpi label="Advance held" value={inr(adv)} />
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Section title="Open dues" flush>
          {open.length ? (
            <Table head={[{ label: "Demand" }, { label: "Head" }, { label: "Due" }, { label: "Balance", right: true }]}>
              {open.map((x) => <tr key={x.id}><td className={td}>{x.demand.label}</td><td className={td}>{x.head.name}</td><td className={td}>{fmtDate(x.due_date)}</td><td className={`${td} text-right tabular-nums`}>{amt(x.balance)}</td></tr>)}
            </Table>
          ) : <Empty>Nothing is due.</Empty>}
          {adv > 0 && caps.collect && open.length > 0 && (
            <ActionForm action={applyAdvance} className="border-t border-cx-line p-4"><input type="hidden" name="payer_id" value={id} /><Submit className={btnGhost} pending="Applying">Use the advance against these dues</Submit></ActionForm>
          )}
        </Section>
        <Section title="Receipts" flush>
          {(recs.data ?? []).length ? (
            <Table head={[{ label: "Receipt" }, { label: "Date" }, { label: "Mode" }, { label: "Amount", right: true }, { label: "" }]}>
              {(recs.data as { id: number; number: string; receipt_date: string; amount: number; mode: string; status: string }[]).map((r) => (
                <tr key={r.id}><td className={td}><Link href={`/print/receipt/${r.id}`} className={linkCls}>{r.number}</Link>{r.status !== "posted" ? ` (${r.status})` : ""}</td><td className={td}>{fmtDate(r.receipt_date)}</td><td className={td}>{MODE_LABEL[r.mode] ?? r.mode}</td><td className={`${td} text-right tabular-nums`}>{amt(r.amount)}</td>
                  <td className={`${td} text-right`}>
                    {r.status === "posted" && caps.collect && (
                      <details><summary className={`${btnQuiet} cursor-pointer`}>Cancel</summary>
                        <ActionForm action={cancelReceipt} className="mt-2 flex gap-2"><input type="hidden" name="id" value={r.id} /><input name="reason" placeholder="Reason" className={`${inputCls} w-40`} required /><Submit className={btnGhost} pending="Sending">Ask</Submit></ActionForm>
                      </details>
                    )}
                  </td></tr>
              ))}
            </Table>
          ) : <Empty>No receipts yet.</Empty>}
        </Section>
      </div>

      {(caps.setup || caps.collect) && (
        <div className="mt-4 grid items-start gap-4 xl:grid-cols-3">
          {caps.setup && (
            <Section title="Concessions">
              <ul className="mb-3 space-y-1 text-[13.5px]">
                {((pcs.data ?? []) as { id: number; status: string; rule: { name: string; pct: number | null; flat: number | null } }[]).map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-2"><span>{c.rule.name} {c.rule.pct != null ? `(${Number(c.rule.pct)}%)` : `(${amt(c.rule.flat)} per instalment)`}{c.status === "ended" ? ", ended" : ""}</span>
                    {c.status === "approved" && <ActionForm action={endConcession}><input type="hidden" name="id" value={c.id} /><Submit className={btnQuiet} pending="Ending">End</Submit></ActionForm>}</li>
                ))}
                {!(pcs.data ?? []).length && <li className="text-cx-muted">None.</li>}
              </ul>
              <ActionForm action={assignConcession} reset className="grid gap-2">
                <input type="hidden" name="payer_id" value={id} />
                <label className={labelCls} htmlFor="pc-rule">Give a concession (applies to demands raised after it is approved)</label>
                <select id="pc-rule" name="rule_id" className={inputCls} required><option value="">Choose</option>{((rules.data ?? []) as { id: number; name: string }[]).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
                <input name="note" placeholder="Note" className={inputCls} />
                <div><Submit className={btnPrimary} pending="Saving">Give</Submit></div>
              </ActionForm>
            </Section>
          )}
          {caps.setup && demandIds.length > 0 && (
            <Section title="Waive an amount" desc="Waivers wait for a second person to approve; then do the same again to complete it.">
              <ActionForm action={waive} reset className="grid gap-2">
                <select name="demand_id" aria-label="Demand" className={inputCls} required>{demandIds.map(([i, label]) => <option key={i} value={i}>{label}</option>)}</select>
                <input name="amount" inputMode="decimal" placeholder="Amount" className={inputCls} required />
                <input name="reason" placeholder="Reason" className={inputCls} required />
                <div><Submit className={btnPrimary} pending="Sending">Waive</Submit></div>
              </ActionForm>
            </Section>
          )}
          {caps.setup && (adv > 0 || deposits.length > 0) && (
            <Section title="Refund" desc="Refunds wait for a second person to approve; then do the same again to complete it.">
              <ActionForm action={refund} reset className="grid gap-2">
                <input type="hidden" name="payer_id" value={id} />
                <select name="line_id" aria-label="What to refund" className={inputCls}>
                  {adv > 0 && <option value="">Advance held ({amt(adv)})</option>}
                  {deposits.map((d) => <option key={d.id} value={d.id}>{d.head.name}, held {amt(Number(d.paid) - Number(d.refunded))}</option>)}
                </select>
                <input name="amount" inputMode="decimal" placeholder="Amount" className={inputCls} required />
                <select name="account_id" aria-label="Paid from" className={inputCls} required><option value="">Paid from</option>{accts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select>
                <input name="reason" placeholder="Reason" className={inputCls} required />
                <div><Submit className={btnPrimary} pending="Sending">Refund</Submit></div>
              </ActionForm>
            </Section>
          )}
          {caps.setup && (
            <Section title="Add a charge">
              <ActionForm action={addCharge} reset className="grid gap-2">
                <input type="hidden" name="payer_id" value={id} />
                <select name="head_id" aria-label="Head" className={inputCls} required><option value="">Head</option>{((heads.data ?? []) as { id: number; name: string; kind: string }[]).filter((h) => h.kind !== "deposit").map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select>
                <input name="amount" inputMode="decimal" placeholder="Amount" className={inputCls} required />
                <input name="label" placeholder="Description (optional)" className={inputCls} />
                <div><Submit className={btnPrimary} pending="Adding">Add charge</Submit></div>
              </ActionForm>
            </Section>
          )}
        </div>
      )}

      {caps.setup && (
        <PayerLastSections p={p} structures={(structs.data ?? []) as { id: number; name: string; fy: string; class_key: string }[]} accts={accts} summary={(sumr.data ?? null) as { due: number; advance: number; deposits: number } | null}
          transfers={(trs.data ?? []) as never[]} today={todayIST()} billed={((billedR.data ?? []) as unknown[]).length > 0} />
      )}

      {caps.all && (
        <div className="mt-4">
          <Section title="Ledger" desc="Every entry on this payer in the books. Positive balance: they owe." flush>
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
