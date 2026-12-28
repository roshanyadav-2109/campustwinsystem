import Link from "next/link";
import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { OFFER_STATUS, OFFER_TONE, REQUEST_KIND, REQUEST_STATUS, type HandoverRow, type OfferFull, type RequestRow } from "@/lib/offers";
import { QUOTAS, SEAT_CATS, QUOTA, SEAT_CAT } from "@/lib/selection";
import type { ChecklistItem, PaymentRow } from "@/lib/docs";
import { fmtDate, todayIST } from "@/lib/format";
import { when } from "@/lib/leads";
import { Section, Status, inputCls, labelCls, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { Panel } from "@/components/panel";
import { ActionForm, Submit } from "@/components/action-form";
import { makeOffer, officeRequest, recordHandover } from "../offers/actions";
import { recordFee } from "./doc-actions";

const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;
const LIVE = ["waiting_approval", "offered", "accepted", "admitted"];

// The offer, original documents register and requests of one application (1046).
export async function OfficeOffer({ ctx, application, status, programmes, checklist, payments }: {
  ctx: Ctx; application: number; status: string; programmes: { id: number; name: string }[]; checklist: ChecklistItem[]; payments: PaymentRow[];
}) {
  const db = loose(ctx.db);
  const [{ data: of }, { data: rq }, { data: ho }, { data: pg }] = await Promise.all([
    db.from("offer").select("*").eq("application_id", application).order("created_at", { ascending: false }),
    db.from("request").select("id, application_id, kind, payment_id, reason, raised_by_kind, status, decision_note, refund_amount, created_at").eq("application_id", application).order("created_at", { ascending: false }),
    db.from("handover").select("id, item, action, note, by_name, at").eq("application_id", application).order("at", { ascending: false }),
    ctx.isHead ? db.from("programme").select("id, accept_fee").in("id", programmes.map((p) => p.id)) : Promise.resolve({ data: [] }),
  ]);
  const offers = (of ?? []) as OfferFull[], requests = (rq ?? []) as RequestRow[], handover = (ho ?? []) as HandoverRow[];
  const fees = new Map(((pg ?? []) as { id: number; accept_fee: number | null }[]).map((p) => [p.id, p.accept_fee]));
  const live = offers.find((o) => LIVE.includes(o.status));
  const canOffer = ctx.isHead && !live && ["submitted", "under_review", "verified"].includes(status);
  const accPaid = payments.some((p) => p.purpose === "acceptance" && ["paid", "waived"].includes(p.status));
  const paid = payments.filter((p) => p.status === "paid" && p.amount > 0);
  const canHand = (ctx.isCounsellor || ctx.isVerifier);
  const open = requests.some((r) => r.status === "open");
  const needFee = !!live && live.status === "offered" && live.accept_fee > 0 && !accPaid && ctx.isCounsellor;
  const canAsk = ctx.isCounsellor && !["withdrawn", "rejected"].includes(status);
  const sub = "flex min-h-[36px] flex-wrap items-center justify-between gap-2.5";
  return (
    <Section title="Offer" right={canOffer || needFee ? (
      <>
        {needFee && (
          <Panel button="Record seat fee" title="Seat-acceptance fee" className={btnPrimary}>
            <p className="mb-4 rounded-md bg-[#f2f5ff] px-3 py-2 text-[13.5px]">Recording this fee accepts the offer.</p>
            <ActionForm action={recordFee} reset className="space-y-4">
              <input type="hidden" name="application" value={application} /><input type="hidden" name="how" value="office" /><input type="hidden" name="purpose" value="acceptance" />
              <div><label htmlFor="acc-ref" className={labelCls}>Receipt or UPI reference<Req /></label><input id="acc-ref" name="reference" required maxLength={120} className={inputCls} /></div>
              <div><label htmlFor="acc-amt" className={labelCls}>Amount (₹)</label><input id="acc-amt" name="amount" type="number" min={0} step={1} defaultValue={live!.accept_fee} className={inputCls} /></div>
              <div><label htmlFor="acc-on" className={labelCls}>Paid on</label><input id="acc-on" name="paid_on" type="date" defaultValue={todayIST()} className={inputCls} /></div>
              <Submit className={btnPrimary} pending="Saving">Record the fee</Submit>
            </ActionForm>
            {ctx.isHead && (
              <ActionForm action={recordFee} className="mt-6 space-y-4 border-t border-cx-line pt-5">
                <input type="hidden" name="application" value={application} /><input type="hidden" name="how" value="waived" /><input type="hidden" name="purpose" value="acceptance" />
                <div><label htmlFor="acc-why" className={labelCls}>Or waive the fee: reason<Req /></label><input id="acc-why" name="note" required maxLength={300} className={inputCls} /></div>
                <Submit className={btnGhost} pending="Saving">Waive the fee</Submit>
              </ActionForm>
            )}
          </Panel>
        )}
        {canOffer && (
          <Panel button="Make offer" title="Make an offer" className={status === "verified" ? btnPrimary : btnGhost} wide>
            <ActionForm action={makeOffer} className="grid gap-4 sm:grid-cols-2">
              <input type="hidden" name="application" value={application} />
              <div className="sm:col-span-2"><label htmlFor="of-prog" className={labelCls}>Programme<Req /></label>
                <select id="of-prog" name="programme_id" required defaultValue={programmes[0]?.id ?? ""} className={inputCls}>
                  {programmes.map((p) => <option key={p.id} value={p.id}>{p.name}{fees.get(p.id) ? ` (seat fee ₹${fees.get(p.id)!.toLocaleString("en-IN")})` : ""}</option>)}</select></div>
              <div><label htmlFor="of-quota" className={labelCls}>Quota<Req /></label>
                <select id="of-quota" name="quota" required defaultValue="institute" className={inputCls}>{QUOTAS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
              <div><label htmlFor="of-cat" className={labelCls}>Seat category<Req /></label>
                <select id="of-cat" name="seat_category" required defaultValue="open" className={inputCls}>{SEAT_CATS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
              <div><label htmlFor="of-exp" className={labelCls}>Accept by</label><input id="of-exp" name="expires_on" type="date" min={todayIST()} className={inputCls} />
                <p className="mt-1 text-[12px] text-cx-muted">Empty: the usual number of days</p></div>
              <div><label htmlFor="of-fee" className={labelCls}>Seat-acceptance fee (₹)</label><input id="of-fee" name="accept_fee" type="number" min={0} step={1} className={inputCls} />
                <p className="mt-1 text-[12px] text-cx-muted">Empty: the programme&apos;s fee. 0: no fee.</p></div>
              <div><label htmlFor="of-sch" className={labelCls}>Scholarship</label><input id="of-sch" name="scholarship" maxLength={200} className={inputCls} /></div>
              <div><label htmlFor="of-con" className={labelCls}>Concession (₹)</label><input id="of-con" name="concession" type="number" min={0} step={1} className={inputCls} /></div>
              <div className="sm:col-span-2"><label htmlFor="of-note" className={labelCls}>Note on the letter</label><textarea id="of-note" name="letter_note" rows={2} maxLength={1000} className={inputCls} /></div>
              <div className="sm:col-span-2"><Submit className={btnPrimary} pending="Making the offer">Make the offer</Submit></div>
            </ActionForm>
          </Panel>
        )}
      </>
    ) : undefined}>
      <div id="offer" className="divide-y divide-cx-line [&>div]:py-4 [&>div:first-child]:pt-0 [&>div:last-child]:pb-0">
        <div>
          {offers.length > 0 ? (
            <ul className="space-y-2 text-[13.5px]">
              {offers.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-[#f6f7fb] px-4 py-3">
                  <span className="min-w-0"><Link href={`/offers/${o.id}`} className={linkCls}>{o.offer_no}</Link><span className="block text-[12.5px] text-cx-muted">{programmes.find((p) => p.id === o.programme_id)?.name ?? "Programme"}, {QUOTA[o.quota] ?? o.quota}, {SEAT_CAT[o.seat_category] ?? o.seat_category}</span></span>
                  <span className="flex flex-wrap items-center gap-2.5">{["offered", "waiting_approval"].includes(o.status) && <span className="text-[12.5px] text-cx-muted">Accept by {fmtDate(o.expires_on)}</span>}<Status tone={OFFER_TONE[o.status] ?? "off"}>{OFFER_STATUS[o.status] ?? o.status}</Status></span>
                </li>
              ))}
            </ul>
          ) : <p className="text-[13.5px] text-cx-muted">No offer yet</p>}
        </div>

        <div>
          <div className={sub}>
            <p className="text-[13.5px] font-semibold text-cx-text">Original documents</p>
            <div className="flex flex-wrap gap-2.5">
              {handover.length > 0 && <a href={`/letter/documents/${application}`} target="_blank" rel="noopener" className={btnGhost}>Print receipt</a>}
              {canHand && (
                <Panel button="Record" title="Original documents" label="Record original documents">
                  <ActionForm action={recordHandover} reset className="space-y-4">
                    <input type="hidden" name="application" value={application} />
                    <fieldset><legend className={labelCls}>Documents<Req /></legend>
                      <div className="grid gap-2">
                        {checklist.map((c) => <label key={c.kind} className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="items" value={c.label} className="h-4 w-4 accent-[#2b4fd8]" /> {c.label}</label>)}
                      </div></fieldset>
                    <div><label htmlFor="ho-other" className={labelCls}>Another document</label><input id="ho-other" name="other" maxLength={120} className={inputCls} /></div>
                    <div><label htmlFor="ho-act" className={labelCls}>What happened<Req /></label>
                      <select id="ho-act" name="action" required defaultValue="received" className={inputCls}><option value="received">Received by the office</option><option value="returned">Returned to the applicant</option></select></div>
                    <div><label htmlFor="ho-note" className={labelCls}>Note</label><input id="ho-note" name="note" maxLength={300} className={inputCls} /></div>
                    <Submit className={btnPrimary} pending="Saving">Record</Submit>
                  </ActionForm>
                </Panel>
              )}
            </div>
          </div>
          {handover.length > 0 ? (
            <ul className="mt-2 divide-y divide-cx-line text-[13.5px]">
              {handover.map((h) => (
                <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="min-w-0">{h.item}<span className="block text-[12.5px] text-cx-muted">{[h.by_name, when(h.at), h.note].filter(Boolean).join(", ")}</span></span>
                  <Status tone={h.action === "received" ? "ok" : "off"}>{h.action === "received" ? "Received" : "Returned"}</Status>
                </li>
              ))}
            </ul>
          ) : <p className="text-[13px] text-cx-muted">Nothing recorded</p>}
        </div>

        <div>
          <div className={sub}>
            <p className="text-[13.5px] font-semibold text-cx-text">Withdraw or refund</p>
            {canAsk && (
              <Panel button="Record request" title="Request from the applicant">
                <ActionForm action={officeRequest} reset className="space-y-4">
                  <input type="hidden" name="application" value={application} />
                  <div><label htmlFor="rq-kind" className={labelCls}>Request<Req /></label>
                    <select id="rq-kind" name="kind" required defaultValue="withdraw" className={inputCls}><option value="withdraw">Withdraw the application</option><option value="refund">Refund of a payment</option></select></div>
                  <div><label htmlFor="rq-pay" className={labelCls}>Payment to refund</label>
                    <select id="rq-pay" name="payment" defaultValue="" className={inputCls}><option value="">None</option>
                      {paid.map((p) => <option key={p.id} value={p.id}>₹{p.amount.toLocaleString("en-IN")}, {p.purpose === "acceptance" ? "seat-acceptance fee" : "application fee"}, {when(p.created_at)}</option>)}</select></div>
                  <div><label htmlFor="rq-why" className={labelCls}>Reason<Req /></label><input id="rq-why" name="reason" required minLength={3} maxLength={1000} className={inputCls} /></div>
                  <Submit className={btnPrimary} pending="Saving">Record the request</Submit>
                </ActionForm>
              </Panel>
            )}
          </div>
          {requests.length > 0 ? (
            <ul className="mt-2 divide-y divide-cx-line text-[13.5px]">
              {requests.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="min-w-0 flex-1 basis-[220px]">{REQUEST_KIND[r.kind]}
                    <span className="block break-words text-[12.5px] text-cx-muted">{r.raised_by_kind === "applicant" ? "By the applicant" : "By the office"} {when(r.created_at)}: {r.reason}</span>
                    {(r.decision_note || r.refund_amount) && <span className="block text-[12.5px] text-cx-muted">{[r.decision_note ? `Answer: ${r.decision_note}` : "", r.refund_amount ? `Refund ₹${r.refund_amount.toLocaleString("en-IN")}` : ""].filter(Boolean).join(", ")}</span>}</span>
                  <Status tone={r.status === "approved" ? "ok" : r.status === "rejected" ? "bad" : "warn"}>{REQUEST_STATUS[r.status]}</Status>
                </li>
              ))}
            </ul>
          ) : <p className="text-[13px] text-cx-muted">None</p>}
          {open && <p className="mt-2 text-[13px]"><Link href="/offers/requests" className={linkCls}>Open requests</Link></p>}
        </div>
      </div>
    </Section>
  );
}
