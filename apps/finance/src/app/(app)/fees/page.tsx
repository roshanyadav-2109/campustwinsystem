import Link from "next/link";
import { feeCtx, MODE_LABEL } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { todayIST, amt, inr } from "@/lib/format";
import { PageHeader, Section, Kpi, kpiStrip, Table, td, btnPrimary, btnGhost, Empty } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { setupFees } from "./actions";
import { ReviewNotice } from "@/components/review-notice";

export const metadata = { title: "Fees" };

export default async function FeesHome() {
  const { db, org, caps, fs } = await feeCtx("read");
  if (!fs) {
    return (
      <div>
        <PageHeader title="Fees" />
        <Section title="Set up fees" desc="Makes the accounts fees need. You then add your fee heads and students.">
          {caps.setup ? (
            <ActionForm action={setupFees}><Submit className={btnPrimary} pending="Setting up">Set up fees</Submit></ActionForm>
          ) : <p className="text-[13.5px] text-cx-muted">Ask a finance head or accountant to set up fees.</p>}
        </Section>
      </div>
    );
  }
  const l = loose(db);
  const today = todayIST();
  const count = (t: string) => l.from(t).select("id", { count: "exact", head: true }).eq("org_id", org.id);
  const [chk, byMode, ageing, structures, students] = await Promise.all([
    caps.all ? l.rpc("fee_receivable_check", { p_org: org.id }) : Promise.resolve({ data: null }),
    l.rpc("fee_collection", { p_org: org.id, p_from: today, p_to: today, p_by: "mode" }),
    caps.all ? l.rpc("fee_ageing", { p_org: org.id }) : Promise.resolve({ data: null }),
    caps.setup ? count("fee_structure") : Promise.resolve({ count: null }),
    caps.setup ? count("payer") : Promise.resolve({ count: null }),
  ]);
  const c = (chk.data as { demand_balance: number; advance_held: number; difference: number }[] | null)?.[0];
  const modes = (byMode.data ?? []) as { bucket: string; receipts: number; amount: number }[];
  const todayTotal = modes.reduce((s, m) => s + Number(m.amount), 0);
  const ag = (ageing.data ?? []) as { total: number; not_yet_due: number }[];
  const due = ag.reduce((s, r) => s + Number(r.total), 0), notDue = ag.reduce((s, r) => s + Number(r.not_yet_due), 0);

  return (
    <div>
      <PageHeader title="Fees">
        {caps.collect && <Link href="/fees/collect" className={btnPrimary}>Collect a fee</Link>}
      </PageHeader>
      <ReviewNotice db={db} org={org.id} />
      {(structures.count === 0 || students.count === 0) && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-md border border-cx-line bg-cx-card px-4 py-3">
          <p className="text-[13.5px] text-cx-text">{structures.count === 0 ? "No fees are set up yet." : "No students yet."}</p>
          {structures.count === 0 && <Link href="/fees/structures" className={btnGhost}>Add fee heads and structures</Link>}
          {students.count === 0 && <Link href="/fees/payers" className={btnGhost}>Add students</Link>}
        </div>
      )}
      <div className={kpiStrip}>
        <Kpi label="Collected today" value={inr(todayTotal)} sub={`${modes.reduce((s, m) => s + Number(m.receipts), 0)} receipts`} />
        {c && <Kpi label="Yet to collect" value={inr(c.demand_balance)} sub={`${inr(due - notDue)} overdue`} />}
        {c && <Kpi label="Advances held" value={inr(c.advance_held)} />}
        {c && <Kpi label="Fees against the ledger" value={Number(c.difference) === 0 ? "Agrees" : inr(c.difference)} />}
      </div>
      <Section title="Today by mode" flush>
        {modes.length ? (
          <Table head={[{ label: "Mode" }, { label: "Receipts", right: true }, { label: "Amount", right: true }]}>
            {modes.map((m) => <tr key={m.bucket}><td className={td}>{MODE_LABEL[m.bucket] ?? m.bucket}</td><td className={`${td} text-right tabular-nums`}>{m.receipts}</td><td className={`${td} text-right tabular-nums`}>{amt(m.amount)}</td></tr>)}
          </Table>
        ) : <Empty>No receipts today.</Empty>}
      </Section>
    </div>
  );
}
