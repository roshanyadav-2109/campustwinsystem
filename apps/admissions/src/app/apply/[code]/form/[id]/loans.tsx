import { portalRpc } from "@/lib/portal";
import { btnGhost, btnPrimary, inputCls, labelCls, linkCls } from "@/components/ui";
import { askLoan, withdrawLoan } from "../../offer-actions";

const card = "rounded-[10px] border border-cx-line bg-cx-card";
type Loans = { offer_id: number; fee: number; partners: { id: number; name: string; kind: string; offer_text: string | null; min_amount: number | null; max_amount: number | null }[];
  requests: { id: number; ref_no: string; partner: string; amount: number; tenure_months: number | null; status: string; link: string | null }[] };
const STATE: Record<string, string> = { requested: "Sent to the office", shared: "With the partner", in_review: "Partner is checking", approved: "Approved by the partner", rejected: "Not approved", disbursed: "Paid out by the partner", withdrawn: "Withdrawn" };
const KIND: Record<string, string> = { bank: "Bank", nbfc: "Loan company", emi: "Fee in monthly parts (EMI)" };

// "Check loan or EMI options" (1056): partners the institution works with; asking shares your details with that partner only.
export async function LoanOptions({ code, token, application, formId }: { code: string; token: string; application: number; formId: number }) {
  const { data } = await portalRpc<Loans>("portal_loans", { p_code: code, p_token: token, p_app: application });
  if (!data || (!data.partners.length && !data.requests.length)) return null;
  const hidden = <><input type="hidden" name="code" value={code} /><input type="hidden" name="application" value={application} /><input type="hidden" name="form" value={formId} /></>;
  return (
    <section className="mt-8">
      <h2 className="text-[16px] font-semibold text-cx-text">Loan or EMI options</h2>
      <p className="mt-1 text-[13px] text-cx-muted">Partners of the institution. They decide on the loan and deal with you directly; the institution does not take any money for them.</p>
      {data.requests.length > 0 && (
        <div className={`${card} mt-3 divide-y divide-cx-line`}>
          {data.requests.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
              <div><p className="text-[14px] font-medium text-cx-text">{r.partner}: ₹{r.amount.toLocaleString("en-IN")}{r.tenure_months ? ` over ${r.tenure_months} months` : ""}</p>
                <p className="text-[13px] text-cx-muted">{r.ref_no} · {STATE[r.status] ?? r.status}{r.link ? <> · <a href={r.link} target="_blank" rel="noopener noreferrer" className={linkCls}>Continue with the partner</a></> : null}</p></div>
              {["requested", "shared", "in_review"].includes(r.status) && (
                <form action={withdrawLoan}>{hidden}<input type="hidden" name="request" value={r.id} /><button className={btnGhost}>Withdraw</button></form>
              )}
            </div>
          ))}
        </div>
      )}
      {data.partners.length > 0 && (
        <form action={askLoan} className={`${card} mt-3 space-y-3 p-5`}>
          {hidden}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-3"><label className={labelCls}>Partner</label>
              <select name="partner" className={inputCls}>{data.partners.map((p) => <option key={p.id} value={p.id}>{p.name} · {KIND[p.kind] ?? p.kind}{p.offer_text ? ` · ${p.offer_text}` : ""}</option>)}</select></div>
            <div><label className={labelCls}>Amount needed (₹)</label><input name="amount" inputMode="numeric" defaultValue={data.fee || ""} className={inputCls} /></div>
            <div><label className={labelCls}>Months to repay (optional)</label><input name="tenure" type="number" min={1} max={240} className={inputCls} /></div>
          </div>
          <label className="flex items-start gap-2 text-[13.5px] leading-5 text-cx-text"><input type="checkbox" name="consent" className="mt-0.5 h-4 w-4 shrink-0 accent-cx-text" />
            <span>I agree that the institution may share my name, mobile, email, programme, offer and fee with the partner I chose, so that it can contact me about a loan or EMI.</span></label>
          <button className={btnPrimary}>Check my options</button>
        </form>
      )}
    </section>
  );
}
