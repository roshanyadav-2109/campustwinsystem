import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { REQUEST_KIND, REQUEST_STATUS, type RequestRow } from "@/lib/offers";
import { when } from "@/lib/leads";
import { PageHeader, Section, Empty, inputCls, labelCls, btnPrimary, btnDanger, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { decideRequest } from "../actions";

export const metadata = { title: "Requests" };
export const dynamic = "force-dynamic";

type App = { id: number; app_no: string; full_name: string | null };
type Pay = { id: number; amount: number; purpose: string };

export default async function Requests() {
  const ctx = await requireOffice();
  const db = loose(ctx.db);
  const { data } = await db.from("request").select("id, application_id, kind, payment_id, reason, raised_by_kind, status, decision_note, refund_amount, created_at, decided_at")
    .eq("org_id", ctx.org.id).order("created_at", { ascending: false }).limit(300);
  const list = (data ?? []) as RequestRow[];
  const appIds = [...new Set(list.map((r) => r.application_id))];
  const payIds = [...new Set(list.map((r) => r.payment_id).filter((x): x is number => !!x))];
  const [{ data: apps }, { data: pays }] = await Promise.all([
    appIds.length ? db.from("application").select("id, app_no, full_name").in("id", appIds) : Promise.resolve({ data: [] }),
    payIds.length ? db.from("payment").select("id, amount, purpose").in("id", payIds) : Promise.resolve({ data: [] }),
  ]);
  const app = (id: number) => ((apps ?? []) as App[]).find((a) => a.id === id);
  const pay = (id: number | null) => ((pays ?? []) as Pay[]).find((p) => p.id === id);
  const open = list.filter((r) => r.status === "open"), done = list.filter((r) => r.status !== "open");
  const line = (r: RequestRow) => {
    const a = app(r.application_id), p = pay(r.payment_id);
    return (
      <div>
        <p className="text-[13.5px] font-medium text-cx-text">{REQUEST_KIND[r.kind] ?? r.kind}{p ? `: ₹${p.amount.toLocaleString("en-IN")} (${p.purpose === "acceptance" ? "seat-acceptance fee" : "application fee"})` : ""}</p>
        <p className="text-[13px] text-cx-text-2"><Link href={`/applications/${r.application_id}`} className={linkCls}>{a?.full_name ?? "Applicant"} ({a?.app_no ?? r.application_id})</Link> · raised by {r.raised_by_kind === "applicant" ? "the applicant" : "the office"} · {when(r.created_at)}</p>
        <p className="mt-1 text-[13.5px] text-cx-text">{r.reason}</p>
      </div>
    );
  };
  return (
    <div className="space-y-4">
      <PageHeader title="Requests" sub="Applicants asking to withdraw or for a refund. An admissions head decides." />
      <Section title="Open" flush>
        {open.length ? (
          <div className="divide-y divide-cx-line">
            {open.map((r) => {
              const p = pay(r.payment_id);
              return (
                <div key={r.id} className="px-5 py-4">
                  {line(r)}
                  {ctx.isHead && (
                    <ActionForm action={decideRequest} className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_160px]">
                      <input type="hidden" name="request" value={r.id} /><input type="hidden" name="application" value={r.application_id} />
                      <div><label htmlFor={`n${r.id}`} className={labelCls}>Note (needed to not approve)</label>
                        <input id={`n${r.id}`} name="note" maxLength={500} className={inputCls} /></div>
                      {r.kind === "refund" && p ? (
                        <div><label htmlFor={`a${r.id}`} className={labelCls}>Refund amount (₹)</label>
                          <input id={`a${r.id}`} name="amount" type="number" min={1} max={p.amount} step={1} defaultValue={p.amount} className={inputCls} /></div>
                      ) : <div />}
                      <div className="flex flex-wrap gap-2 sm:col-span-2">
                        <Submit className={btnPrimary} pending="Saving">Approve</Submit>
                        <button type="submit" name="decision" value="reject" className={btnDanger}>Do not approve</button>
                      </div>
                    </ActionForm>
                  )}
                </div>
              );
            })}
          </div>
        ) : <Empty>No open requests.</Empty>}
      </Section>
      {done.length > 0 && (
        <Section title="Decided" flush>
          <div className="divide-y divide-cx-line">
            {done.map((r) => (
              <div key={r.id} className="px-5 py-4">
                {line(r)}
                <p className="mt-1 text-[13px] text-cx-muted">{REQUEST_STATUS[r.status]}{r.refund_amount ? `: ₹${r.refund_amount.toLocaleString("en-IN")} to refund` : ""}{r.decided_at ? ` · ${when(r.decided_at)}` : ""}{r.decision_note ? ` · ${r.decision_note}` : ""}</p>
              </div>
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}
