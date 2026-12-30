import { Who } from "@/components/who";
import Link from "next/link";
import { feeCtx } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { fmtDate, inr } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, tdHide, btnGhost, btnPrimary, inputCls, labelCls, Status, Kpi, kpiStrip } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { checkAccountsAgain, markAccountsClearance } from "./actions";

export const metadata = { title: "No-dues check" };

type Row = { id: number; run_id: number; school_id: number; student_id: number; name: string; admission_no: string; status: "pending" | "clear" | "due";
  amount: number | null; note: string | null; auto_note: string | null; manual: boolean; at: string | null };
type Run = { id: number; batch: string; campus: string; closes_on: string | null };
type Money = { due: number; fines: number; deposit: number; refund: number };
type Data = { can: boolean; can_mark?: boolean; campuses?: number; runs?: Run[]; rows?: Row[]; money?: Record<string, Money> };

// Accounts no-dues clearance (0945): final-year students whose clearance the Registrar has started in CampusTwin, on the
// campuses whose fees these books keep. What each still owes, fines among it, the deposit held and what goes back; the
// accounts office marks cleared or not cleared. The student sees one combined status in CampusTwin.
export default async function AccountsClearance({ searchParams }: { searchParams: Promise<{ show?: string; run?: string }> }) {
  const ctx = await feeCtx("all");
  const sp = await searchParams;
  const { data, error } = await loose(ctx.db).rpc("clearance_list", { p_org: ctx.org.id, p_refresh: false });
  const d = (error ? { can: false } : data ?? { can: false }) as Data;
  const runs = d.runs ?? [];
  const runId = Number(sp.run) || null;
  const all = (d.rows ?? []).filter((r) => !runId || r.run_id === runId);
  const rows = sp.show === "all" ? all : all.filter((r) => r.status !== "clear");
  const money = d.money ?? {};
  const canMark = !!d.can_mark && !ctx.readOnly;
  const many = new Set(runs.map((r) => r.campus)).size > 1;
  const q = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ show: sp.show, run: sp.run, ...o }).filter(([, v]) => v) as [string, string][]);
    return `/fees/clearance${p.size ? `?${p}` : ""}`;
  };
  const sum = (k: keyof Money) => all.reduce((a, r) => a + Number(money[String(r.student_id)]?.[k] ?? 0), 0);
  return (
    <>
      <PageHeader title="No-dues check" sub="Accounts no dues for students leaving. They see the result in CampusTwin." />
      {!d.can || !d.campuses ? <Empty>No campus keeps its fees in these books yet.</Empty> : !runs.length ? <Empty>No-dues check has not started. The Registrar starts it in CampusTwin for a final-year batch.</Empty> : (
        <div className="space-y-4">
          <div className={kpiStrip}>
            <Kpi label="Students" value={all.length} />
            <Kpi label="Still owed" value={inr(sum("due"))} />
            <Kpi label="Deposits with you" value={inr(sum("deposit"))} />
            <Kpi label="Deposits to refund" value={inr(sum("refund"))} />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <Link href={q({ show: sp.show === "all" ? undefined : "all" })} className={btnGhost}>{sp.show === "all" ? "Only not cleared" : "Show everyone"}</Link>
            {runs.length > 1 && runs.map((r) => (
              <Link key={r.id} href={q({ run: runId === r.id ? undefined : String(r.id) })} className={`rounded-md border px-2 py-1 ${runId === r.id ? "border-cx-text font-medium" : "border-cx-line text-cx-text-2"}`}>{many ? `${r.campus}: ` : ""}{r.batch}</Link>
            ))}
            {canMark && <ActionForm action={checkAccountsAgain}><Submit className={btnGhost} pending="Checking">Check dues again</Submit></ActionForm>}
            {runs[0]?.closes_on && <span className="text-cx-muted">Clear by {fmtDate(runs[0].closes_on)}</span>}
          </div>
          <ActionForm action={markAccountsClearance} className="space-y-4">
            <Section flush>
              {rows.length ? (
                <Table head={[{ label: "" }, { label: "Student" }, { label: "Admission no", hide: true }, { label: "Still owed", right: true }, { label: "Fines", right: true }, { label: "Deposit held", right: true }, { label: "Refund", right: true }, { label: "Status" }]}>
                  {rows.map((r) => {
                    const m = money[String(r.student_id)];
                    return (
                      <tr key={r.id}>
                        <td className={`${td} w-8`}>{canMark && <input type="checkbox" name="item" value={r.id} aria-label={`Tick ${r.name}`} className="h-4 w-4 accent-cx-text" />}</td>
                        <td className={td}><Who id={r.admission_no} name={r.name} /></td><td className={tdHide}>{r.admission_no}</td>
                        <td className={`${td} text-right tabular-nums`}>{inr(m?.due ?? 0)}</td>
                        <td className={`${td} text-right tabular-nums`}>{inr(m?.fines ?? 0)}</td>
                        <td className={`${td} text-right tabular-nums`}>{inr(m?.deposit ?? 0)}</td>
                        <td className={`${td} text-right tabular-nums`}>{inr(m?.refund ?? 0)}</td>
                        <td className={td}>{r.status === "clear" ? <Status tone="ok">Cleared</Status> : r.status === "due" ? <Status tone="bad">Not cleared{r.amount ? ` ${inr(r.amount)}` : ""}</Status> : <Status tone="off">Waiting</Status>}
                          {r.note && <span className="block max-w-64 text-[12px] text-cx-muted">{r.note}</span>}</td>
                      </tr>
                    );
                  })}
                </Table>
              ) : <Empty>{all.length ? "Everyone here is cleared." : "No students in this no-dues check."}</Empty>}
            </Section>
            {canMark && rows.length > 0 && (
              <Section title="Mark ticked students">
                <div className="grid gap-3 sm:grid-cols-[180px_140px_1fr_auto] sm:items-end">
                  <div><label htmlFor="cl-status" className={labelCls}>Mark as</label>
                    <select id="cl-status" name="status" required defaultValue="clear" className={inputCls}>
                      <option value="clear">Cleared</option><option value="due">Not cleared</option><option value="automatic">Back to automatic</option>
                    </select></div>
                  <div><label htmlFor="cl-amount" className={labelCls}>Amount due (₹)</label><input id="cl-amount" name="amount" inputMode="decimal" className={inputCls} /></div>
                  <div><label htmlFor="cl-note" className={labelCls}>Note</label><input id="cl-note" name="note" maxLength={300} placeholder="Deposit adjusted against fees" className={inputCls} /></div>
                  <Submit className={btnPrimary} pending="Saving">Save</Submit>
                </div>
              </Section>
            )}
          </ActionForm>
        </div>
      )}
    </>
  );
}
