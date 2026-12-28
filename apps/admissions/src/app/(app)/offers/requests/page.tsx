import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { REQUEST_KIND, REQUEST_STATUS, type RequestRow } from "@/lib/offers";
import { when } from "@/lib/leads";
import { PageHeader, Section, Table, td, tdHide, Empty, Status, inputCls, labelCls, btnPrimary, btnDanger } from "@/components/ui";
import { Panel } from "@/components/panel";
import { Student } from "@/components/people";
import { ActionForm, Submit } from "@/components/action-form";
import { decideRequest } from "../actions";
import { onPhone } from "@/phone/on-phone";
import { PhoneRequests } from "@/phone/offers/requests";

export const metadata = { title: "Requests" };
export const dynamic = "force-dynamic";

type App = { id: number; app_no: string; full_name: string | null };
type Pay = { id: number; amount: number; purpose: string };
const SHORT: Record<string, string> = { withdraw: "Withdraw", refund: "Refund" };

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
  const who = (r: RequestRow) => <Student href={`/applications/${r.application_id}`} name={app(r.application_id)?.full_name ?? "Applicant"} small={app(r.application_id)?.app_no ?? String(r.application_id)} />;
  const what = (r: RequestRow) => {
    const p = pay(r.payment_id);
    return <span title={REQUEST_KIND[r.kind]}><span className="font-medium">{SHORT[r.kind] ?? r.kind}{p ? ` ₹${p.amount.toLocaleString("en-IN")}` : ""}</span>{p && <span className="block text-[12.5px] text-cx-muted">{p.purpose === "acceptance" ? "Seat-acceptance fee" : "Application fee"}</span>}</span>;
  };
  const decide = (r: RequestRow) => {
    const p = pay(r.payment_id);
    return ctx.isHead && (
          <Panel button="Decide" title={REQUEST_KIND[r.kind] ?? "Request"}>
            {who(r)}
            <p className="my-4 break-words rounded-md bg-[#f6f7fb] px-3 py-2 text-[13.5px]">{r.reason}</p>
            <ActionForm action={decideRequest} className="space-y-4">
              <input type="hidden" name="request" value={r.id} /><input type="hidden" name="application" value={r.application_id} />
              {r.kind === "refund" && p && (
                <div><label htmlFor={`a${r.id}`} className={labelCls}>Refund amount (₹)</label>
                  <input id={`a${r.id}`} name="amount" type="number" min={1} max={p.amount} step={1} defaultValue={p.amount} className={inputCls} /></div>
              )}
              <div><label htmlFor={`n${r.id}`} className={labelCls}>Note (needed to not approve)</label>
                <input id={`n${r.id}`} name="note" maxLength={500} className={inputCls} /></div>
              <div className="flex flex-wrap gap-2">
                <Submit className={btnPrimary} pending="Saving">Approve</Submit>
                <button type="submit" name="decision" value="reject" className={btnDanger}>Do not approve</button>
              </div>
            </ActionForm>
          </Panel>
    );
  };
  const phone = await onPhone();
  return (
    <div className="space-y-4">
      <PageHeader title="Requests" />
      {phone ? (
        list.length ? <PhoneRequests open={open} done={done} decide={decide} who={(r) => { const p = pay(r.payment_id); return { name: app(r.application_id)?.full_name ?? "Applicant", asks: `${SHORT[r.kind] ?? r.kind}${p ? ` ₹${p.amount.toLocaleString("en-IN")}` : ""}` }; }} />
          : <p className="py-10 text-center text-[13.5px] text-cx-text-2">No open requests</p>
      ) : <>
      <Section title="Open" flush>
        {open.length ? (
          <Table head={[{ label: "Applicant" }, { label: "Asks to" }, { label: "Reason", hide: true }, { label: "Asked", hide: true }, ...(ctx.isHead ? [{ label: <span className="sr-only">Decide</span>, right: true }] : [])]}>
            {open.map((r) => {
              return (
                <tr key={r.id}>
                  <td className={td}>{who(r)}</td>
                  <td className={td}>{what(r)}</td>
                  <td className={`${tdHide} max-w-[360px] break-words`}>{r.reason}</td>
                  <td className={tdHide}>{when(r.created_at)}<span className="block text-[12.5px] text-cx-muted">{r.raised_by_kind === "applicant" ? "by the applicant" : "by the office"}</span></td>
                  {ctx.isHead && (
                    <td className={`${td} text-right`}>
                      {decide(r)}
                    </td>
                  )}
                </tr>
              );
            })}
          </Table>
        ) : <Empty>No open requests</Empty>}
      </Section>
      {done.length > 0 && (
        <Section title="Decided" flush>
          <Table head={[{ label: "Applicant" }, { label: "Asked to", hide: true }, { label: "Answer" }, { label: "Reason", hide: true }, { label: "Note", hide: true }, { label: "Decided", hide: true }]}>
            {done.map((r) => (
              <tr key={r.id}>
                <td className={td}>{who(r)}</td>
                <td className={tdHide}>{what(r)}</td>
                <td className={td}><Status tone={r.status === "approved" ? "ok" : "bad"}>{REQUEST_STATUS[r.status]}</Status>{r.refund_amount ? <span className="mt-1 block text-[12.5px] text-cx-muted">₹{r.refund_amount.toLocaleString("en-IN")} to refund</span> : null}</td>
                <td className={`${tdHide} max-w-[260px] break-words`}>{r.reason}</td>
                <td className={`${tdHide} max-w-[220px] break-words`}>{r.decision_note}</td>
                <td className={`${tdHide} whitespace-nowrap`}>{r.decided_at ? when(r.decided_at) : ""}</td>
              </tr>
            ))}
          </Table>
        </Section>
      )}
      </>}
    </div>
  );
}
