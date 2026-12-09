import Link from "next/link";
import { requireMoney } from "@/lib/giving-access";
import { loose } from "@/lib/loose";
import { fmtWhen, inr } from "@/lib/format";
import { PAYMENT_STATE, dayOffset } from "@/lib/giving";
import { PageHeader, Section, Empty, Status, Table, td, btnGhost, inputCls, linkCls, Kpi, kpiStrip } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { resolvePayment } from "../../giving/actions";

export const metadata = { title: "Reconcile payments" };

type R = { public_id: string; created_at: string; purpose: string; amount: number; status: string; is_test: boolean; provider_payment_id: string | null; needs_review: boolean; review_reason: string | null;
  refunded_amount: number; donation_id: number | null; donation_status: string | null; receipt_number: string | null; state: string };

// Gateway payments against the donation ledger: what the gateway proved, what was recorded, and anything that needs a person.
export default async function Reconcile({ searchParams }: { searchParams: Promise<{ days?: string; all?: string }> }) {
  const { db, org } = await requireMoney();
  const sp = await searchParams;
  const days = [7, 30, 90, 365].includes(Number(sp.days)) ? Number(sp.days) : 30;
  const to = dayOffset(0);
  const from = dayOffset(-days);
  const { data } = await loose(db).rpc("reconcile", { p_org: org.id, p_from: from, p_to: to });
  const rows = (data ?? []) as R[];
  const real = rows.filter((r) => !r.is_test);
  const review = rows.filter((r) => r.state === "review" || r.state === "paid_no_donation");
  const shown = sp.all ? rows : rows.filter((r) => r.state !== "abandoned");
  const paid = real.filter((r) => r.status === "paid" || r.status === "refunded");
  const sum = (a: R[]) => a.reduce((t, r) => t + Number(r.amount), 0);

  return (
    <div>
      <PageHeader title="Reconcile payments" keep sub={`Last ${days} days. Test payments are listed but not counted.`}>
        {[7, 30, 90, 365].map((d) => <Link key={d} href={`/office/reconcile?days=${d}`} className={btnGhost}>{d} days</Link>)}
      </PageHeader>
      <div className={kpiStrip}>
        <Kpi label="Paid through the gateway" value={inr(sum(paid.filter((r) => r.status === "paid")))} sub={`${paid.filter((r) => r.status === "paid").length} payments`} />
        <Kpi label="Refunded" value={inr(sum(paid.filter((r) => r.status === "refunded")))} />
        <Kpi label="Need review" value={review.length} sub={review.length ? "see below" : "all matched"} />
      </div>
      {review.length > 0 && (
        <Section title="Needs a person" keep desc="Money was taken but something did not apply, or a refund was partial. Fix it (for example record the donation by hand), then mark it resolved with a note.">
          <ul className="divide-y divide-cx-line">
            {review.map((r) => (
              <li key={r.public_id} className="py-3 text-[13.5px]">
                <p className="text-cx-text">{inr(r.amount)} · {r.purpose} · {fmtWhen(r.created_at)} · gateway id {r.provider_payment_id ?? "none"}</p>
                <p className="text-cx-bad">{r.review_reason ?? "No donation is linked to this payment"}</p>
                <ActionForm action={resolvePayment} className="mt-2 flex gap-2"><input type="hidden" name="ref" value={r.public_id} /><label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">What you did <input name="note" required minLength={3} maxLength={200} placeholder="What you did" aria-label="What you did" className={`${inputCls} max-w-sm`} /></label><Submit className={btnGhost}>Mark resolved</Submit></ActionForm>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <div className="mt-4">
        <Section flush title="Payments" right={<Link href={`/office/reconcile?days=${days}${sp.all ? "" : "&all=1"}`} className={linkCls}>{sp.all ? "Hide not completed" : "Show not completed"}</Link>}>
          {shown.length ? (
            <Table head={[{ label: "When" }, { label: "For" }, { label: "State" }, { label: "Donation" }, { label: "Amount", right: true }]}>
              {shown.map((r) => {
                const st = PAYMENT_STATE[r.state] ?? PAYMENT_STATE.ok;
                return (
                  <tr key={r.public_id}>
                    <td className={td}>{fmtWhen(r.created_at)}</td>
                    <td className={td}>{r.purpose}{r.is_test ? " (test)" : ""}</td>
                    <td className={td}><Status tone={st.tone}>{st.label}</Status></td>
                    <td className={td}>{r.donation_id ? <Link href={`/giving/receipt/${r.donation_id}`} className={linkCls}>{r.receipt_number ?? "No 80G"}{r.donation_status === "cancelled" ? " (cancelled)" : ""}</Link> : ""}</td>
                    <td className={`${td} text-right tabular-nums`}>{inr(r.amount)}{Number(r.refunded_amount) ? <span className="block text-[12px] text-cx-muted">refunded {inr(r.refunded_amount)}</span> : null}</td>
                  </tr>
                );
              })}
            </Table>
          ) : <Empty>No payments in this period.</Empty>}
        </Section>
      </div>
    </div>
  );
}
