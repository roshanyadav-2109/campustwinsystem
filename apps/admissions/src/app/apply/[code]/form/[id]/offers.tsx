import { portalRpc } from "@/lib/portal";
import { fmtDate } from "@/lib/format";
import { OFFER_STATUS, REQUEST_KIND, REQUEST_STATUS, type PortalOffers } from "@/lib/offers";
import { QUOTA, SEAT_CAT } from "@/lib/selection";
import type { FeesView } from "@/lib/docs";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { btnGhost, btnPrimary, btnDanger, inputCls, labelCls, linkCls } from "@/components/ui";
import { askRequest, payToAccept, respondOffer } from "../../offer-actions";

const card = "rounded-[10px] border border-cx-line bg-cx-card";
const Hidden = ({ code, application, formId }: { code: string; application: number; formId: number }) => (
  <><input type="hidden" name="code" value={code} /><input type="hidden" name="application" value={application} /><input type="hidden" name="form" value={formId} /></>
);

// The applicant's offers: accept (or accept and pay the seat fee), decline, the printable letter, and requests to withdraw or for a refund (1046).
export async function OfferSection({ code, token, application, formId, status, msg }: { code: string; token: string; application: number; formId: number; status: string; msg?: string }) {
  const [{ data }, { data: fees }] = await Promise.all([
    portalRpc<PortalOffers>("portal_offers", { p_code: code, p_token: token, p_app: application }),
    portalRpc<FeesView>("portal_fees", { p_code: code, p_token: token, p_app: application }),
  ]);
  if (!data) return null;
  const paid = (fees?.payments ?? []).filter((p) => p.status === "paid" && p.amount > 0);
  const canAsk = !["withdrawn", "rejected"].includes(status);
  if (!data.offers.length && !data.requests.length && !paid.length && !msg) return null;
  return (
    <div className="mt-8 space-y-6">
      {msg && <p role="status" className="rounded-md border border-cx-line bg-cx-card px-4 py-3 text-[14px] text-cx-text">{msg}</p>}
      {data.offers.length > 0 && (
        <section>
          <h2 className="text-[16px] font-semibold text-cx-text">Offer</h2>
          <div className={`${card} mt-3 divide-y divide-cx-line`}>
            {data.offers.map((o) => (
              <div key={o.id} className="px-5 py-4">
                <p className="text-[14px] font-medium text-cx-text">{o.programme}{o.campus ? `, ${o.campus}` : ""} · {OFFER_STATUS[o.status] ?? o.status}</p>
                <p className="text-[13.5px] text-cx-text-2">{QUOTA[o.quota] ?? o.quota} quota · {SEAT_CAT[o.seat_category] ?? o.seat_category} seat · Offer {o.offer_no}</p>
                {o.status === "offered" && <p className="text-[13.5px] text-cx-text-2">Accept by {fmtDate(o.expires_on)}</p>}
                {o.status === "accepted" && o.admit_by && <p className="text-[13.5px] text-cx-text-2">Complete your admission by {fmtDate(o.admit_by)}</p>}
                {o.accept_fee > 0 && <p className="text-[13.5px] text-cx-text-2">Seat-acceptance fee ₹{o.accept_fee.toLocaleString("en-IN")}{o.fee_paid ? " (paid)" : ""}</p>}
                {o.scholarship && <p className="text-[13.5px] text-cx-text-2">Scholarship: {o.scholarship}</p>}
                {o.concession ? <p className="text-[13.5px] text-cx-text-2">Concession: ₹{o.concession.toLocaleString("en-IN")}</p> : null}
                {o.letter_note && <p className="mt-1 text-[13.5px] text-cx-text">{o.letter_note}</p>}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {o.status === "offered" && (
                    o.accept_fee > 0 && !o.fee_paid ? (
                      <form action={payToAccept}><Hidden code={code} application={application} formId={formId} /><button className={btnPrimary}>Accept and pay ₹{o.accept_fee.toLocaleString("en-IN")}</button></form>
                    ) : (
                      <form action={respondOffer}><Hidden code={code} application={application} formId={formId} /><input type="hidden" name="offer" value={o.id} /><input type="hidden" name="accept" value="1" /><button className={btnPrimary}>Accept</button></form>
                    )
                  )}
                  {o.status === "offered" && (
                    <form action={respondOffer}><Hidden code={code} application={application} formId={formId} /><input type="hidden" name="offer" value={o.id} /><input type="hidden" name="accept" value="0" />
                      <ConfirmSubmit message="Decline this offer? The seat goes to someone else and this cannot be undone." className={btnDanger}>Decline</ConfirmSubmit></form>
                  )}
                  {["offered", "accepted", "admitted"].includes(o.status) && <a href={`/apply/${code}/offer/${o.id}`} target="_blank" rel="noopener" className={btnGhost}>Offer letter</a>}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
      {(data.requests.length > 0 || (canAsk && status !== "draft")) && (
        <section>
          <h2 className="text-[16px] font-semibold text-cx-text">Withdraw or ask for a refund</h2>
          {data.requests.length > 0 && (
            <div className={`${card} mt-3 divide-y divide-cx-line`}>
              {data.requests.map((r) => (
                <div key={r.id} className="px-5 py-3.5">
                  <p className="text-[14px] font-medium text-cx-text">{REQUEST_KIND[r.kind]}: {REQUEST_STATUS[r.status]}</p>
                  <p className="text-[13.5px] text-cx-text-2">{r.reason}</p>
                  {r.decision_note && <p className="text-[13.5px] text-cx-text">Answer from the office: {r.decision_note}</p>}
                </div>
              ))}
            </div>
          )}
          {canAsk && status !== "draft" && (
            <details className={`${card} mt-3 px-5 py-4`}>
              <summary className={`cursor-pointer text-[13.5px] font-medium ${linkCls}`}>Ask to withdraw, or for a refund</summary>
              <form action={askRequest} className="mt-3 space-y-3">
                <Hidden code={code} application={application} formId={formId} />
                <div><label htmlFor="kind" className={labelCls}>What do you want?<span className="text-cx-bad" aria-hidden="true"> *</span></label>
                  <select id="kind" name="kind" required defaultValue="withdraw" className={inputCls}><option value="withdraw">Withdraw my application and give up my seat</option>{paid.length > 0 && <option value="refund">Refund of a payment</option>}</select></div>
                {paid.length > 0 && (
                  <div><label htmlFor="payment" className={labelCls}>Payment (for a refund)</label>
                    <select id="payment" name="payment" defaultValue="" className={inputCls}><option value="">None</option>
                      {paid.map((p) => <option key={p.id} value={p.id}>₹{p.amount.toLocaleString("en-IN")} · {p.purpose === "acceptance" ? "seat-acceptance fee" : "application fee"}{p.paid_on ? ` · ${fmtDate(p.paid_on)}` : ""}</option>)}</select></div>
                )}
                <div><label htmlFor="reason" className={labelCls}>Why?<span className="text-cx-bad" aria-hidden="true"> *</span></label><textarea id="reason" name="reason" required minLength={3} maxLength={1000} rows={3} className={inputCls} /></div>
                <button className={btnPrimary}>Send to the office</button>
              </form>
            </details>
          )}
        </section>
      )}
    </div>
  );
}
