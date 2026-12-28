import { portalRpc } from "@/lib/portal";
import { btnGhost, Chip, linkCls, Section } from "@/components/ui";
import { askLoan, withdrawLoan } from "../../offer-actions";
import { bigBtn, check, field, label } from "../../portal-frame";

export type Loans = { offer_id: number; fee: number; partners: { id: number; name: string; kind: string; offer_text: string | null; min_amount: number | null; max_amount: number | null }[];
  requests: { id: number; ref_no: string; partner: string; amount: number; tenure_months: number | null; status: string; link: string | null }[] };
const STATE: Record<string, string> = { requested: "Sent to the office", shared: "With the partner", in_review: "Partner is checking", approved: "Approved by the partner", rejected: "Not approved", disbursed: "Paid out by the partner", withdrawn: "Withdrawn" };
const KIND: Record<string, string> = { bank: "Bank", nbfc: "Loan company", emi: "Fee in monthly parts (EMI)" };

type Props = { code: string; application: number; formId: number };

// "Check loan or EMI options" (1056): partners the institution works with; asking shares your details with that partner only.
export async function LoanOptions({ token, ...p }: Props & { token: string }) {
  const { data } = await portalRpc<Loans>("portal_loans", { p_code: p.code, p_token: token, p_app: p.application });
  return data ? <LoanOptionsView {...p} data={data} /> : null;
}

export function LoanOptionsView({ code, application, formId, data }: Props & { data: Loans }) {
  if (!data.partners.length && !data.requests.length) return null;
  const hidden = <><input type="hidden" name="code" value={code} /><input type="hidden" name="application" value={application} /><input type="hidden" name="form" value={formId} /></>;
  return (
    <Section title="Loan or EMI" className="mt-4">
      {data.requests.length > 0 && (
        <div className="mb-4 divide-y divide-cx-line border-b border-cx-line">
          {data.requests.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-3 py-3 first:pt-0">
              <div className="min-w-0 space-y-1"><p className="text-[14.5px] font-medium">{r.partner}: ₹{r.amount.toLocaleString("en-IN")}{r.tenure_months ? ` over ${r.tenure_months} months` : ""}</p>
                <Chip tone={r.status === "approved" || r.status === "disbursed" ? "ok" : r.status === "rejected" ? "bad" : r.status === "withdrawn" ? "off" : "info"}>{STATE[r.status] ?? r.status}</Chip>
                <p className="text-[13px] text-cx-muted">{r.ref_no}</p>
                {r.link && <p className="text-[13.5px]"><a href={r.link} target="_blank" rel="noopener noreferrer" className={linkCls}>Continue with the partner</a></p>}</div>
              {["requested", "shared", "in_review"].includes(r.status) && (
                <form action={withdrawLoan}>{hidden}<input type="hidden" name="request" value={r.id} /><button className={btnGhost}>Withdraw</button></form>
              )}
            </div>
          ))}
        </div>
      )}
      {data.partners.length > 0 && (
        <form action={askLoan} className="space-y-4">
          {hidden}
          <div><label className={label}>Partner</label>
            <select name="partner" aria-label="Partner" className={field}>{data.partners.map((p) => <option key={p.id} value={p.id}>{p.name}, {KIND[p.kind] ?? p.kind}{p.offer_text ? `, ${p.offer_text}` : ""}</option>)}</select></div>
          <div className="grid grid-cols-2 items-end gap-3">
            <div><label className={label}>Amount (₹)</label><input name="amount" aria-label="Amount needed in rupees" inputMode="numeric" defaultValue={data.fee || ""} className={field} /></div>
            <div><label className={label}>Months (optional)</label><input name="tenure" aria-label="Months to repay, optional" type="number" min={1} max={240} className={field} /></div>
          </div>
          <label className="flex items-start gap-3 text-[13.5px] leading-5"><input type="checkbox" name="consent" className={check} />
            <span>I agree that the institution may share my name, mobile, email, programme, offer and fee with the partner I chose, so that it can contact me about a loan or EMI.</span></label>
          <p className="text-[13px] text-cx-muted">The partner decides on the loan, not the institution.</p>
          <button className={bigBtn}>Check my options</button>
        </form>
      )}
    </Section>
  );
}
