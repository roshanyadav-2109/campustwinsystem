import Link from "next/link";
import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { OFFER_STATUS, OFFER_TONE, REQUEST_KIND, REQUEST_STATUS, type HandoverRow, type OfferFull, type RequestRow } from "@/lib/offers";
import { QUOTAS, SEAT_CATS, QUOTA, SEAT_CAT } from "@/lib/selection";
import type { ChecklistItem, PaymentRow } from "@/lib/docs";
import { fmtDate, todayIST } from "@/lib/format";
import { when } from "@/lib/leads";
import { Section, Status, inputCls, labelCls, btnPrimary, btnGhost, linkCls } from "@/components/ui";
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
  return (
    <Section title="Offer" desc="Seat offer, original documents and requests.">
      <div id="offer" className="space-y-6">
        {offers.length > 0 ? (
          <ul className="divide-y divide-cx-line rounded-md border border-cx-line text-[13.5px]">
            {offers.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                <span className="text-cx-text"><Link href={`/offers/${o.id}`} className={linkCls}>{o.offer_no}</Link> · {programmes.find((p) => p.id === o.programme_id)?.name ?? "Programme"} · {QUOTA[o.quota] ?? o.quota}, {SEAT_CAT[o.seat_category] ?? o.seat_category}</span>
                <span className="text-cx-text-2"><Status tone={OFFER_TONE[o.status] ?? "off"}>{OFFER_STATUS[o.status] ?? o.status}</Status>{["offered", "waiting_approval"].includes(o.status) ? ` · accept by ${fmtDate(o.expires_on)}` : ""}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-[13.5px] text-cx-muted">No offer yet.</p>}

        {live && live.status === "offered" && live.accept_fee > 0 && !accPaid && ctx.isCounsellor && (
          <div className="space-y-3 rounded-md border border-cx-line p-4">
            <p className="text-[13.5px] font-medium text-cx-text">Seat-acceptance fee: ₹{live.accept_fee.toLocaleString("en-IN")}. Recording it accepts the offer.</p>
            <ActionForm action={recordFee} reset className="grid gap-3 sm:grid-cols-3">
              <input type="hidden" name="application" value={application} /><input type="hidden" name="how" value="office" /><input type="hidden" name="purpose" value="acceptance" />
              <div><label htmlFor="acc-ref" className={labelCls}>Receipt or UPI reference<Req /></label><input id="acc-ref" name="reference" required maxLength={120} className={inputCls} /></div>
              <div><label htmlFor="acc-amt" className={labelCls}>Amount (₹)</label><input id="acc-amt" name="amount" type="number" min={0} step={1} defaultValue={live.accept_fee} className={inputCls} /></div>
              <div><label htmlFor="acc-on" className={labelCls}>Paid on</label><input id="acc-on" name="paid_on" type="date" defaultValue={todayIST()} className={inputCls} /></div>
              <div className="sm:col-span-3"><Submit className={btnPrimary} pending="Saving">Record the fee</Submit></div>
            </ActionForm>
            {ctx.isHead && (
              <ActionForm action={recordFee} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                <input type="hidden" name="application" value={application} /><input type="hidden" name="how" value="waived" /><input type="hidden" name="purpose" value="acceptance" />
                <div><label htmlFor="acc-why" className={labelCls}>Waive the fee: reason<Req /></label><input id="acc-why" name="note" required maxLength={300} className={inputCls} /></div>
                <Submit className={btnGhost} pending="Saving">Waive the fee</Submit>
              </ActionForm>
            )}
          </div>
        )}

        {canOffer && (
          <ActionForm action={makeOffer} className="grid gap-3 rounded-md border border-cx-line p-4 sm:grid-cols-2">
            <input type="hidden" name="application" value={application} />
            <p className="text-[13.5px] font-medium text-cx-text sm:col-span-2">Make an offer</p>
            <div><label htmlFor="of-prog" className={labelCls}>Programme<Req /></label>
              <select id="of-prog" name="programme_id" required defaultValue={programmes[0]?.id ?? ""} className={inputCls}>
                {programmes.map((p) => <option key={p.id} value={p.id}>{p.name}{fees.get(p.id) ? ` (seat fee ₹${fees.get(p.id)!.toLocaleString("en-IN")})` : ""}</option>)}</select></div>
            <div><label htmlFor="of-quota" className={labelCls}>Quota<Req /></label>
              <select id="of-quota" name="quota" required defaultValue="institute" className={inputCls}>{QUOTAS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
            <div><label htmlFor="of-cat" className={labelCls}>Seat category<Req /></label>
              <select id="of-cat" name="seat_category" required defaultValue="open" className={inputCls}>{SEAT_CATS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
            <div><label htmlFor="of-exp" className={labelCls}>Accept by</label><input id="of-exp" name="expires_on" type="date" min={todayIST()} className={inputCls} />
              <p className="mt-1 text-[12px] text-cx-muted">Empty: the number of days in Settings, Offers.</p></div>
            <div><label htmlFor="of-fee" className={labelCls}>Seat-acceptance fee (₹)</label><input id="of-fee" name="accept_fee" type="number" min={0} step={1} className={inputCls} />
              <p className="mt-1 text-[12px] text-cx-muted">Empty: the programme&apos;s fee. 0: no fee.</p></div>
            <div><label htmlFor="of-sch" className={labelCls}>Scholarship</label><input id="of-sch" name="scholarship" maxLength={200} className={inputCls} /></div>
            <div><label htmlFor="of-con" className={labelCls}>Concession (₹)</label><input id="of-con" name="concession" type="number" min={0} step={1} className={inputCls} /></div>
            <div className="sm:col-span-2"><label htmlFor="of-note" className={labelCls}>Note on the letter</label><textarea id="of-note" name="letter_note" rows={2} maxLength={1000} className={inputCls} /></div>
            <div className="sm:col-span-2"><Submit className={btnPrimary} pending="Making the offer">Make the offer</Submit></div>
          </ActionForm>
        )}

        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[13.5px] font-medium text-cx-text">Original documents</p>
            {handover.length > 0 && <a href={`/letter/documents/${application}`} target="_blank" rel="noopener" className={btnGhost}>Documents received (print)</a>}
          </div>
          {handover.length > 0 ? (
            <ul className="mb-3 divide-y divide-cx-line rounded-md border border-cx-line text-[13.5px]">
              {handover.map((h) => (
                <li key={h.id} className="px-4 py-2"><span className="text-cx-text">{h.item}: {h.action === "received" ? "received" : "returned"}</span>
                  <span className="block text-[12.5px] text-cx-muted">{h.by_name ?? ""} {when(h.at)}{h.note ? ` · ${h.note}` : ""}</span></li>
              ))}
            </ul>
          ) : <p className="mb-3 text-[13px] text-cx-muted">Nothing recorded.</p>}
          {canHand && (
            <ActionForm action={recordHandover} reset className="space-y-3 rounded-md border border-cx-line p-4">
              <input type="hidden" name="application" value={application} />
              <fieldset><legend className={labelCls}>Documents<Req /></legend>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {checklist.map((c) => <label key={c.kind} className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="items" value={c.label} className="h-4 w-4 accent-cx-text" /> {c.label}</label>)}
                </div></fieldset>
              <div className="grid gap-3 sm:grid-cols-3">
                <div><label htmlFor="ho-other" className={labelCls}>Another document</label><input id="ho-other" name="other" maxLength={120} className={inputCls} /></div>
                <div><label htmlFor="ho-act" className={labelCls}>What happened<Req /></label>
                  <select id="ho-act" name="action" required defaultValue="received" className={inputCls}><option value="received">Received by the office</option><option value="returned">Returned to the applicant</option></select></div>
                <div><label htmlFor="ho-note" className={labelCls}>Note</label><input id="ho-note" name="note" maxLength={300} className={inputCls} /></div>
              </div>
              <Submit className={btnPrimary} pending="Saving">Record</Submit>
            </ActionForm>
          )}
        </div>

        <div>
          <p className="mb-2 text-[13.5px] font-medium text-cx-text">Requests to withdraw or for a refund</p>
          {requests.length > 0 ? (
            <ul className="mb-3 divide-y divide-cx-line rounded-md border border-cx-line text-[13.5px]">
              {requests.map((r) => (
                <li key={r.id} className="px-4 py-2"><span className="text-cx-text">{REQUEST_KIND[r.kind]}: {REQUEST_STATUS[r.status]}</span>
                  <span className="block text-[12.5px] text-cx-muted">{r.raised_by_kind === "applicant" ? "Asked by the applicant" : "Recorded by the office"} {when(r.created_at)} · {r.reason}{r.decision_note ? ` · Answer: ${r.decision_note}` : ""}{r.refund_amount ? ` · Refund ₹${r.refund_amount.toLocaleString("en-IN")}` : ""}</span></li>
              ))}
            </ul>
          ) : <p className="mb-3 text-[13px] text-cx-muted">None.</p>}
          {open && <p className="mb-3 text-[13px] text-cx-text-2"><Link href="/offers/requests" className={linkCls}>An admissions head decides open requests</Link>.</p>}
          {ctx.isCounsellor && !["withdrawn", "rejected"].includes(status) && (
            <ActionForm action={officeRequest} reset className="grid gap-3 rounded-md border border-cx-line p-4 sm:grid-cols-2">
              <input type="hidden" name="application" value={application} />
              <p className="text-[13.5px] font-medium text-cx-text sm:col-span-2">Record a request from the applicant</p>
              <div><label htmlFor="rq-kind" className={labelCls}>Request<Req /></label>
                <select id="rq-kind" name="kind" required defaultValue="withdraw" className={inputCls}><option value="withdraw">Withdraw the application</option><option value="refund">Refund of a payment</option></select></div>
              <div><label htmlFor="rq-pay" className={labelCls}>Payment to refund (for a refund)</label>
                <select id="rq-pay" name="payment" defaultValue="" className={inputCls}><option value="">None</option>
                  {paid.map((p) => <option key={p.id} value={p.id}>₹{p.amount.toLocaleString("en-IN")} · {p.purpose === "acceptance" ? "seat-acceptance fee" : "application fee"} · {when(p.created_at)}</option>)}</select></div>
              <div className="sm:col-span-2"><label htmlFor="rq-why" className={labelCls}>Reason<Req /></label><input id="rq-why" name="reason" required minLength={3} maxLength={1000} className={inputCls} /></div>
              <div className="sm:col-span-2"><Submit className={btnGhost} pending="Saving">Record the request</Submit></div>
            </ActionForm>
          )}
        </div>
      </div>
    </Section>
  );
}
