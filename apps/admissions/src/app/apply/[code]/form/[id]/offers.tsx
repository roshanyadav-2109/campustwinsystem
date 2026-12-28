import { portalRpc } from "@/lib/portal";
import { fmtDate } from "@/lib/format";
import { OFFER_STATUS, REQUEST_KIND, REQUEST_STATUS, type PortalOffers } from "@/lib/offers";
import { QUOTA, SEAT_CAT } from "@/lib/selection";
import type { FeesView } from "@/lib/docs";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { Chip, Facts, linkCls, Section, type Tone } from "@/components/ui";
import { askRequest, payToAccept, respondOffer } from "../../offer-actions";
import { bigBtn, bigDanger, bigGhost, field, label, Note, Req } from "../../portal-frame";

const Hidden = ({ code, application, formId }: { code: string; application: number; formId: number }) => (
  <><input type="hidden" name="code" value={code} /><input type="hidden" name="application" value={application} /><input type="hidden" name="form" value={formId} /></>
);
const TONE: Record<string, Tone> = { waiting_approval: "info", offered: "info", accepted: "ok", admitted: "ok", declined: "bad", expired: "off", withdrawn: "off" };

type Props = { code: string; application: number; formId: number; status: string; msg?: string };

// The applicant's offers: accept (or accept and pay the seat fee), decline, the printable letter, and requests to withdraw or for a refund (1046).
export async function OfferSection({ token, ...p }: Props & { token: string }) {
  const [{ data }, { data: fees }] = await Promise.all([
    portalRpc<PortalOffers>("portal_offers", { p_code: p.code, p_token: token, p_app: p.application }),
    portalRpc<FeesView>("portal_fees", { p_code: p.code, p_token: token, p_app: p.application }),
  ]);
  return data ? <OfferSectionView {...p} data={data} fees={fees} /> : null;
}

export function OfferSectionView({ code, application, formId, status, msg, data, fees }: Props & { data: PortalOffers; fees: FeesView | null }) {
  const paid = (fees?.payments ?? []).filter((p) => p.status === "paid" && p.amount > 0);
  const canAsk = !["withdrawn", "rejected"].includes(status);
  if (!data.offers.length && !data.requests.length && !paid.length && !msg) return null;
  return (
    <div className="mt-4 space-y-4">
      {msg && <Note>{msg}</Note>}
      {data.offers.map((o) => (
        <Section key={o.id} title="Your offer" right={<Chip tone={TONE[o.status] ?? "off"}>{OFFER_STATUS[o.status] ?? o.status}</Chip>}>
          <p className="mb-3 text-[18px] font-semibold tracking-[-0.01em]">{o.programme}{o.campus ? `, ${o.campus}` : ""}</p>
          <Facts rows={[
            ["Offer", o.offer_no],
            ["Quota", QUOTA[o.quota] ?? o.quota],
            ["Seat", SEAT_CAT[o.seat_category] ?? o.seat_category],
            ...(o.status === "offered" ? [["Accept by", fmtDate(o.expires_on)] as [string, string]] : []),
            ...(o.status === "accepted" && o.admit_by ? [["Finish admission by", fmtDate(o.admit_by)] as [string, string]] : []),
            ...(o.accept_fee > 0 ? [["Seat fee", <span key="fee" className="inline-flex items-center gap-2">₹{o.accept_fee.toLocaleString("en-IN")}{o.fee_paid && <Chip tone="ok">Paid</Chip>}</span>] as [string, React.ReactNode]] : []),
            ...(o.scholarship ? [["Scholarship", o.scholarship] as [string, string]] : []),
            ...(o.concession ? [["Concession", `₹${o.concession.toLocaleString("en-IN")}`] as [string, string]] : []),
          ]} />
          {o.letter_note && <p className="mt-3 rounded-lg bg-[#f6f7fb] px-4 py-3 text-[13.5px]">{o.letter_note}</p>}
          <div className="mt-4 space-y-2">
            {o.status === "offered" && (
              o.accept_fee > 0 && !o.fee_paid ? (
                <form action={payToAccept}><Hidden code={code} application={application} formId={formId} /><button className={bigBtn}>Accept and pay ₹{o.accept_fee.toLocaleString("en-IN")}</button></form>
              ) : (
                <form action={respondOffer}><Hidden code={code} application={application} formId={formId} /><input type="hidden" name="offer" value={o.id} /><input type="hidden" name="accept" value="1" /><button className={bigBtn}>Accept</button></form>
              )
            )}
            {["offered", "accepted", "admitted"].includes(o.status) && <a href={`/apply/${code}/offer/${o.id}`} target="_blank" rel="noopener" className={bigGhost}>Offer letter</a>}
            {o.status === "offered" && (
              <form action={respondOffer}><Hidden code={code} application={application} formId={formId} /><input type="hidden" name="offer" value={o.id} /><input type="hidden" name="accept" value="0" />
                <ConfirmSubmit message="Decline this offer? The seat goes to someone else and this cannot be undone." className={bigDanger}>Decline</ConfirmSubmit></form>
            )}
          </div>
        </Section>
      ))}
      {(data.requests.length > 0 || (canAsk && status !== "draft")) && (
        <Section>
          {data.requests.length > 0 && (
            <div className="mb-3 divide-y divide-cx-line">
              {data.requests.map((r) => (
                <div key={r.id} className="py-3 first:pt-0">
                  <p className="flex flex-wrap items-center justify-between gap-2 text-[14.5px] font-medium">{REQUEST_KIND[r.kind]}<Chip tone={r.status === "approved" ? "ok" : r.status === "rejected" ? "bad" : "info"}>{REQUEST_STATUS[r.status]}</Chip></p>
                  <p className="text-[13.5px] text-cx-text-2">{r.reason}</p>
                  {r.decision_note && <p className="mt-1 text-[13.5px]">Office: {r.decision_note}</p>}
                </div>
              ))}
            </div>
          )}
          {canAsk && status !== "draft" && (
            <details>
              <summary className={`cursor-pointer text-center text-[14px] ${linkCls}`}>Withdraw or ask for a refund</summary>
              <form action={askRequest} className="mt-4 space-y-4">
                <Hidden code={code} application={application} formId={formId} />
                <div><label htmlFor="kind" className={label}>What do you want?<Req /></label>
                  <select id="kind" name="kind" required defaultValue="withdraw" className={field}><option value="withdraw">Withdraw my application and give up my seat</option>{paid.length > 0 && <option value="refund">Refund of a payment</option>}</select></div>
                {paid.length > 0 && (
                  <div><label htmlFor="payment" className={label}>Payment (for a refund)</label>
                    <select id="payment" name="payment" defaultValue="" className={field}><option value="">None</option>
                      {paid.map((p) => <option key={p.id} value={p.id}>₹{p.amount.toLocaleString("en-IN")}, {p.purpose === "acceptance" ? "seat-acceptance fee" : "application fee"}{p.paid_on ? `, ${fmtDate(p.paid_on)}` : ""}</option>)}</select></div>
                )}
                <div><label htmlFor="reason" className={label}>Why?<Req /></label><textarea id="reason" name="reason" required minLength={3} maxLength={1000} rows={3} className={field} /></div>
                <button className={bigBtn}>Send to the office</button>
              </form>
            </details>
          )}
        </Section>
      )}
    </div>
  );
}
