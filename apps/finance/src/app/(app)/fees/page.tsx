import Link from "next/link";
import { feeCtx, MODE_LABEL } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { todayIST, fmtDate, rs } from "@/lib/format";
import { PageHeader, Section, Kpi, kpiStrip, btnPrimary, btnGhost, linkCls, Empty } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { setupFees } from "./actions";
import { Jobs, Pic, type Job } from "@/components/pic";
import { Split } from "@/components/split";
import { shortInr } from "@/components/charts";
import { MODE_PIC } from "@/lib/mode-pic";
import { ReviewNotice } from "@/components/review-notice";

export const metadata = { title: "Fees" };

export default async function FeesHome() {
  const { db, org, caps, fs } = await feeCtx("read");
  if (!fs) {
    return (
      <div>
        <PageHeader title="Fees" />
        <Section title="Set up fees" desc="Makes the accounts fees need. You then add your fees and students.">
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

  const jobs: Job[] = [
    ...(caps.collect ? [{ href: "/fees/collect", label: "Collect a fee" }] : []),
    { href: "/fees/payers", label: "Students" },
    ...(caps.all ? [{ href: "/fees/defaulters", label: "Who has not paid" }, { href: "/fees/reminders", label: "Send reminders" }] : []),
    ...(caps.collect ? [{ href: "/fees/receipts", label: "Receipts" }, { href: "/fees/day-close", label: "Close the day" }] : []),
  ];
  const n = modes.reduce((s, m) => s + Number(m.receipts), 0), most = Math.max(1, ...modes.map((m) => Number(m.amount))), late = due - notDue;
  const steps = [
    ...(structures.count === 0 ? [{ href: "/fees/structures", label: "Add your fees", pic: "money" as const }] : []),
    ...(students.count === 0 ? [{ href: "/fees/payers", label: "Add students", pic: "student" as const }] : []),
  ];

  return (
    <div>
      <PageHeader title="Fees" sub={fmtDate(today)} />
      <ReviewNotice db={db} org={org.id} />
      {steps.length > 0 && <Section title="Start with this" className="mb-3"><div className="flex flex-wrap gap-3">{steps.map((x) => <Link key={x.href} href={x.href} className={`${btnGhost} !h-14 gap-3 pr-5 text-[14px]`}><Pic name={x.pic} size={36} />{x.label}</Link>)}</div></Section>}
      <Jobs items={jobs} />
      <div className={kpiStrip.replace("mb-4", "mb-3")}>
        <Kpi label="Collected today" value={todayTotal ? rs(todayTotal) : "N/A"} pic="money" sub={n ? `${n} receipt${n === 1 ? "" : "s"}` : undefined} />
        {c && <Kpi label="Still to collect" value={due ? rs(c.demand_balance) : "N/A"} pic="clock" href="/fees/defaulters">{due > 0 && <Split a={notDue} b={late} an="Not due yet" bn="Late" bad fmt={shortInr} />}</Kpi>}
        {c && <Kpi label="Paid in advance" value={Number(c.advance_held) ? rs(c.advance_held) : "N/A"} pic="wallet" />}
        {c && <Kpi label="Fees and books" pic={Number(c.difference) === 0 ? "approve" : "search"} value={Number(c.difference) === 0 ? "Match" : "Do not match"} sub={Number(c.difference) === 0 ? undefined : <span className="font-medium text-cx-bad">{rs(Math.abs(c.difference))} apart</span>} />}
      </div>
      <Section title="How it was paid today" right={caps.collect && <Link href="/fees/receipts" className={linkCls}>View all</Link>}>
        {modes.length && todayTotal > 0 ? (
          <ul className="space-y-4">
            {modes.map((m) => (
              <li key={m.bucket} className="flex items-center gap-4">
                <Pic name={MODE_PIC[m.bucket] ?? "wallet"} size={44} />
                <div className="min-w-0 flex-1">
                  <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[14px]"><span className="truncate">{MODE_LABEL[m.bucket] ?? m.bucket}<span className="ml-2 text-[13px] text-cx-muted">{m.receipts} receipt{Number(m.receipts) === 1 ? "" : "s"}</span></span><b className="font-semibold tabular-nums">{rs(m.amount)}</b></div>
                  <div className="h-2.5 rounded-full bg-[#eaf3ee]"><div className="h-full rounded-full bg-[#14b866]" style={{ width: `${(Number(m.amount) / most) * 100}%` }} /></div>
                </div>
              </li>
            ))}
          </ul>
        ) : <Empty pic="money" action={caps.collect && <Link href="/fees/collect" className={btnPrimary}>Collect a fee</Link>}>Nothing collected today</Empty>}
      </Section>
    </div>
  );
}
