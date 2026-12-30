import { Who } from "@/components/who";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate, todayIST } from "@/lib/format";
import { PageHeader, Section, Empty, Kpi, kpiStrip, Status, Table, td, tdHide, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { decide, recommend } from "./actions";

export const metadata = { title: "Trial period" };

type Due = {
  employee_id: number; name: string; code: string; joined: string | null; probation_end: string; days_left: number; head: string | null; mine: boolean;
  recommendation: string | null; extend_months: number | null; comment: string | null; recommended_by: string | null; decision: string | null;
};
type Done = { name: string; code: string; probation_end: string; decision: string; recommendation: string | null; decided_at: string };

const REC: Record<string, string> = { confirm: "Confirm", extend: "Extend", not_confirm: "Do not confirm" };
const DECISION: Record<string, string> = { confirmed: "Confirmed", extended: "Extended", not_confirmed: "Not confirmed" };

export default async function Probation() {
  const ctx = await getCtx();
  const { data, error } = await loose(ctx.db).rpc("probation_list", { p_org: ctx.org.id });
  if (error || !data) redirect("/home");
  const { hr, due, decided } = data as { hr: boolean; due: Due[]; decided: Done[] };
  const today = todayIST();

  return (
    <div className="max-w-[960px]">
      <PageHeader title="Trial period" />
      <div className={kpiStrip}>
        <Kpi label="Due in 60 days" value={due.filter((d) => d.days_left >= 0).length} />
        <Kpi label="Past the end date" value={due.filter((d) => d.days_left < 0).length} />
        <Kpi label={hr ? "Waiting for the head" : "Waiting for you"} value={due.filter((d) => !d.recommendation && !d.decision).length} />
      </div>
      <div className="space-y-4">
        <Section title="Trial ending" flush>
          {due.length ? (
            <ul className="space-y-3">
              {due.map((d) => (
                <li key={d.employee_id} className="rounded-[4px] border border-cx-line bg-cx-card px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex flex-wrap items-center gap-x-8 gap-y-2"><Who id={d.employee_id} name={d.name} size={36} /><span className="text-[13px] text-cx-text-2">ID no. {d.code}</span></span>
                    <Status tone={d.days_left < 0 ? "bad" : d.days_left <= 14 ? "warn" : "off"}>Ends {fmtDate(d.probation_end)}</Status>
                  </div>
                  <p className="mt-1 text-[13px] text-cx-muted">Joined {d.joined ? fmtDate(d.joined) : "-"}{hr ? `, head: ${d.head ?? "not set"}` : ""}</p>
                  {d.recommendation && (
                    <p className="mt-2 text-[13.5px] text-cx-text-2">
                      {d.recommended_by ?? "Head"} recommends: <b className="font-medium text-cx-text">{REC[d.recommendation]}{d.extend_months ? ` by ${d.extend_months} months` : ""}</b>
                      {d.comment ? <span className="block whitespace-pre-line">{d.comment}</span> : null}
                    </p>
                  )}
                  {d.decision && <p className="mt-2 text-[13.5px] text-cx-text-2">HR: {DECISION[d.decision]}</p>}

                  {d.mine && !d.decision && (
                    <ActionForm action={recommend} className="mt-3 grid gap-3 sm:grid-cols-[180px_130px_1fr_auto] sm:items-end">
                      <input type="hidden" name="employee_id" value={d.employee_id} />
                      <div><label htmlFor={`r-${d.employee_id}`} className={labelCls}>Your recommendation</label>
                        <select id={`r-${d.employee_id}`} name="recommendation" required defaultValue={d.recommendation ?? ""} className={inputCls}><option value="">Choose</option>{Object.entries(REC).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
                      <div><label htmlFor={`m-${d.employee_id}`} className={labelCls}>Months, if extending</label><input id={`m-${d.employee_id}`} name="months" type="number" min={1} max={12} defaultValue={d.extend_months ?? ""} className={inputCls} /></div>
                      <div><label htmlFor={`c-${d.employee_id}`} className={labelCls}>Comment</label><input id={`c-${d.employee_id}`} name="comment" maxLength={2000} defaultValue={d.comment ?? ""} className={inputCls} /></div>
                      <Submit className={btnGhost} pending="Sending">Send to HR</Submit>
                    </ActionForm>
                  )}

                  {hr && !d.decision && (
                    <details className="mt-3">
                      <summary className="cursor-pointer text-[13px] text-cx-link">Decide</summary>
                      <ActionForm action={decide} className="mt-3 grid gap-3 sm:grid-cols-3">
                        <input type="hidden" name="employee_id" value={d.employee_id} />
                        <div><label htmlFor={`d-${d.employee_id}`} className={labelCls}>Decision</label>
                          <select id={`d-${d.employee_id}`} name="decision" required defaultValue="" className={inputCls}><option value="">Choose</option>{Object.entries(DECISION).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
                        <div><label htmlFor={`e-${d.employee_id}`} className={labelCls}>Confirmed from</label><input id={`e-${d.employee_id}`} name="effective" type="date" defaultValue={d.probation_end < today ? today : d.probation_end} className={inputCls} /></div>
                        <div><label htmlFor={`u-${d.employee_id}`} className={labelCls}>Extended until</label><input id={`u-${d.employee_id}`} name="until" type="date" className={inputCls} /></div>
                        <div className="sm:col-span-3"><label htmlFor={`n-${d.employee_id}`} className={labelCls}>Note (needed if not confirming)</label><input id={`n-${d.employee_id}`} name="note" maxLength={1000} className={inputCls} /></div>
                        <div><Submit className={btnPrimary}>Save decision</Submit></div>
                      </ActionForm>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          ) : <Empty>No trial period is ending soon.</Empty>}
        </Section>

        {hr && decided.length > 0 && (
          <Section title="Decided" flush>
            <Table head={[{ label: "Person" }, { label: "ID no.", hide: true }, { label: "Trial over" }, { label: "Head said" }, { label: "Decision" }]}>
              {decided.map((x) => (
                <tr key={`${x.code}-${x.probation_end}`} className="border-t border-cx-line">
                  <td className={td}><Who id={x.code} name={x.name} /></td><td className={tdHide}>{x.code}</td>
                  <td className={td}>{fmtDate(x.probation_end)}</td>
                  <td className={td}>{x.recommendation ? REC[x.recommendation] : "-"}</td>
                  <td className={td}>{DECISION[x.decision]}, {fmtDate(x.decided_at.slice(0, 10))}</td>
                </tr>
              ))}
            </Table>
          </Section>
        )}
      </div>
    </div>
  );
}
