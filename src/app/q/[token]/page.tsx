import type { Metadata } from "next";
import * as B from "@/lib/billing";
import { inr, dmy, PLAN_NAME, TYPE_NAME } from "@/lib/sales-shared";
import { TOKEN_RE, proofFor, requestInfo, codeDelivery, codePending, onlineProvider } from "@/lib/quote-link";

// The customer's own quote (migration 1003). The link alone shows only the institution's name and a masked email; the quote
// itself opens after the person proves one of the emails it was sent to. Plain forms that post to the routes beside this page,
// so it works without JavaScript. Never shows our margin, cost, the fee we priced from, or the discount limits.
export const metadata: Metadata = { title: "Your CampusTwin quote", robots: { index: false, follow: false } };

const card = "rounded-[10px] border border-cx-line bg-cx-card";
const input = "w-full rounded-md border border-cx-line-strong bg-white px-3 py-2 text-[14px] text-cx-text outline-none focus:border-cx-text focus:ring-1 focus:ring-cx-text";
const label = "mb-1 block text-[13px] font-medium text-cx-text-2";
const primary = "inline-flex h-10 items-center justify-center rounded-md bg-cx-text px-4 text-[14px] font-medium text-white hover:bg-black";
const ghost = "inline-flex h-10 items-center justify-center rounded-md border border-cx-line-strong bg-white px-4 text-[14px] font-medium text-cx-text hover:bg-cx-raised";
const Req = () => <span aria-hidden data-req className="text-cx-bad"> *</span>;

const MSG: Record<string, string> = {
  accepted: "Thank you. Your acceptance is recorded and your invoice is below. Our team will be in touch to set up your account.",
  changes: "Thank you. We have your note and will send you a revised quote.",
  declined: "Thank you for letting us know.",
  paid: "Payment received. Your receipt is on the invoice.",
  cancelled: "The payment was cancelled. Nothing was charged.",
};

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-cx-bg text-cx-text">
      <header className="border-b border-cx-line bg-white px-6 py-4 sm:px-10">
        {/* eslint-disable-next-line @next/next/no-img-element -- static brand wordmark */}
        <img src="/brand/campustwin-wordmark.webp" alt="CampusTwin" className="h-6 w-auto" />
      </header>
      <main className="mx-auto w-full max-w-[860px] space-y-4 px-5 pb-16 pt-8">{children}</main>
    </div>
  );
}
const Alert = ({ text, bad }: { text: string; bad?: boolean }) => <p role={bad ? "alert" : "status"} className={`${card} px-4 py-3 text-[14px] ${bad ? "text-cx-bad" : "text-cx-text-2"}`}>{text}</p>;

export default async function QuotePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { token } = await params;
  const sp = await searchParams;
  if (!TOKEN_RE.test(token)) return <Frame><Alert text="This link is not valid." bad /></Frame>;
  const peek = await B.qPeek(token);
  if (peek.state !== "ok") {
    const why = peek.state === "replaced" ? "This quote has been updated. Please use the newest link we sent you." : peek.state === "expired" ? "This quote has expired. Ask us for a new one."
      : peek.state === "revoked" ? "This link has been stopped. Ask us for a new one." : "This link is not valid.";
    return <Frame><Alert text={why} bad /></Frame>;
  }
  const secret = await proofFor(token);
  const { ip, ua } = await requestInfo();
  const v = secret ? await B.qView(token, secret, ip, ua) : null;
  const err = sp.e ? <Alert text={sp.e.slice(0, 200)} bad /> : null;

  if (!v?.quote) {
    const delivery = await codeDelivery();
    const pending = sp.step === "code" ? await codePending(token) : null;
    return (
      <Frame>
        <section className={`${card} p-6`}>
          <h1 className="text-[24px] font-semibold leading-8">Your quote for {peek.institution}</h1>
          <p className="mt-2 text-[14px] leading-6 text-cx-text-2">Quote {peek.number}. To keep it private, first confirm that you are the person it was sent to ({(peek.emails ?? []).join(", ")}).</p>
          {err && <div className="mt-4">{err}</div>}
          <div className="mt-5 space-y-5">
            <a href={`/q/${token}/google`} className={ghost}>Continue with Google</a>
            {delivery && (pending ? (
              <form method="post" action={`/q/${token}/verify`} className="space-y-3 border-t border-cx-line pt-5">
                <p className="text-[13.5px] text-cx-text-2">We made a code for {pending.email}.</p>
                {pending.demo && <p className="rounded-md border border-dashed border-cx-warn px-3 py-2 text-[13px] text-cx-text-2">Demo environment: no email is sent. Your code is <strong className="font-mono text-cx-text">{pending.demo}</strong>.</p>}
                <div className="max-w-[240px]"><label className={label} htmlFor="q-code">The 6-digit code<Req /></label>
                  <input id="q-code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required className={input} /></div>
                <div className="flex flex-wrap items-center gap-3"><button className={primary}>Open my quote</button>
                  <a href={`/q/${token}`} className="text-[13.5px] text-cx-link hover:underline">Use another email</a></div>
              </form>
            ) : (
              <form method="post" action={`/q/${token}/code`} className="space-y-3 border-t border-cx-line pt-5">
                <div className="max-w-[360px]"><label className={label} htmlFor="q-email">Or get a one-time code: your email<Req /></label>
                  <input id="q-email" name="email" type="email" required autoComplete="email" className={input} /></div>
                <button className={ghost}>Send me a code</button>
              </form>
            ))}
          </div>
        </section>
      </Frame>
    );
  }

  const q = v.quote; const cu = v.customer; const co = v.company;
  const open = ["sent", "viewed"].includes(q.status);
  const provider = cu ? await onlineProvider() : null;
  return (
    <Frame>
      {sp.m && MSG[sp.m] && <Alert text={MSG[sp.m]} />}
      {err}
      <section className={`${card} p-6`}>
        <p className="text-[13px] text-cx-muted">Quote {q.number} v{q.revision} · valid until {dmy(q.valid_until)}</p>
        <h1 className="mt-1 text-[24px] font-semibold leading-8">CampusTwin for {q.institution}</h1>
        <p className="mt-1 text-[14px] text-cx-text-2">{TYPE_NAME[q.type] ?? q.type}{q.city ? `, ${q.city}` : ""} · Products: {q.products.join(", ") || "CampusTwin"} · Signed in as {v.email}</p>
        <table className="mt-5 w-full text-[14px]">
          <thead><tr className="border-b border-cx-line text-left text-[13px] text-cx-text-2"><th className="py-2 font-medium">Year</th><th className="py-2 text-right font-medium">{q.unit === "user" ? "Users" : "Students"}</th><th className="py-2 text-right font-medium">{q.unit === "user" ? "Per user" : "Per student"}</th><th className="py-2 text-right font-medium">Amount</th></tr></thead>
          <tbody>{q.years.map((y) => (
            <tr key={y.year} className="border-b border-cx-line"><td className="py-2">Year {y.year}{y.lines.length > 1 && <span className="block text-[12.5px] text-cx-muted">{y.lines.map((l) => `${l.campus}: ${l.students.toLocaleString("en-IN")}`).join(" · ")}</span>}</td>
              <td className="py-2 text-right tabular-nums">{y.students.toLocaleString("en-IN")}{q.unit === "user" && <span className="block text-[12.5px] text-cx-muted">{(y.student_users ?? 0).toLocaleString("en-IN")} students, {(y.staff_users ?? 0).toLocaleString("en-IN")} staff</span>}</td><td className="py-2 text-right tabular-nums">{inr(y.price_per_student)}</td><td className="py-2 text-right tabular-nums">{inr(y.amount)}</td></tr>))}</tbody>
        </table>
        {q.unit === "user" && <p className="mt-3 text-[13px] text-cx-text-2">A student with their parents is one user. Each teacher or staff member with a sign-in is one user.</p>}
        <dl className="mt-4 grid gap-x-10 gap-y-1 text-[14px] sm:grid-cols-2">
          {[["Yearly total (year 1)", inr(q.yearly_total)], ["Years", `${q.years.length}, ${PLAN_NAME[q.payment_plan] ?? q.payment_plan}`], ["Subscription total", inr(q.subtotal)],
            ["One-time set-up", inr(q.setup_fee)], [`GST ${q.gst_pct}%`, inr(q.gst)], ["Contract total with GST", inr(q.total)],
            ...(q.per_student_whole_course != null ? [[`Per student, whole ${q.course_years}-year course`, inr(q.per_student_whole_course)]] : []),
            ...(q.discount_pct > 0 ? [["Includes a discount of", `${q.discount_pct}%`]] : []),
            ...(q.saving ? [["Saving against your current system", inr(q.saving)]] : [])].map(([k, val]) => (
            <div key={k} className="flex justify-between gap-4 border-b border-cx-line py-1.5"><dt className="text-cx-muted">{k}</dt><dd className="tabular-nums font-medium">{val}</dd></div>))}
        </dl>
        <p className="mt-3 text-[13px] text-cx-muted">SMS and WhatsApp credits are not included. Prices in Indian rupees.</p>
      </section>

      <section className={`${card} p-6`}>
        <h2 className="text-[17px] font-semibold">Ways to pay</h2>
        <ul className="mt-2 space-y-1.5 text-[14px] text-cx-text-2">
          {provider && <li>Online, from your invoice below, once the quote is accepted.</li>}
          {co.bank_account_no ? <li>Bank transfer (NEFT, RTGS or IMPS) to {co.bank_account_name ?? co.legal_name}, account {co.bank_account_no}, IFSC {co.bank_ifsc}, {co.bank_name}{co.bank_branch ? `, ${co.bank_branch}` : ""}. Send us the UTR.</li>
            : <li>Bank transfer: we send our bank details with your invoice.</li>}
          <li>Cheque or demand draft in favour of {co.legal_name ?? "our company"}{cu?.latest_instrument_date ? `, dated on or before ${dmy(cu.latest_instrument_date)}` : ""}.</li>
          <li>Against your purchase order, on the payment terms we agree.</li>
        </ul>
      </section>

      {q.accepted && (
        <Alert text={`Accepted by ${q.accepted.name}, ${q.accepted.designation}, on ${dmy(q.accepted.at)}${q.accepted.by_staff ? " (recorded by our team from your signed copy)" : ""}.`} />
      )}

      {cu && cu.invoices.map((i) => (
        <section key={i.id} className={`${card} p-6`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h2 className="text-[17px] font-semibold">{i.kind === "tax" ? "Tax invoice" : "Proforma invoice"} {i.number}</h2>
              <p className="mt-0.5 text-[13.5px] text-cx-text-2">{dmy(i.issue_date)} · due {dmy(i.due_date)} · total {inr(i.total)} · {i.status === "paid" ? "paid" : `balance ${inr(Math.max(0, i.money.due))}`}{i.money.pending > 0 ? ` (${inr(i.money.pending)} waiting to clear)` : ""}</p></div>
            <div className="flex flex-wrap gap-2">
              <a href={`/q/${token}/invoice/${i.id}`} target="_blank" rel="noreferrer" className={ghost}>View or print</a>
              {provider && i.status === "open" && i.money.outstanding > 0 && (
                <form method="post" action={`/q/${token}/pay`}><input type="hidden" name="invoice" value={i.id} />
                  <button className={primary}>Pay {inr(i.money.outstanding)} online{provider === "test" ? " (test)" : ""}</button></form>
              )}
            </div>
          </div>
          {i.payments.length > 0 && <ul className="mt-3 space-y-1 text-[13.5px] text-cx-text-2">{i.payments.map((p, k) => (
            <li key={k}>{p.method === "test" ? "Online (TEST, no real money)" : B.METHOD[p.method] ?? p.method}{p.instrument_no ? ` ${p.instrument_no}` : ""}{p.utr ? ` UTR ${p.utr}` : ""}: {inr(p.amount)}{p.tds > 0 ? ` + TDS ${inr(p.tds)}` : ""} · {B.PSTATUS[p.status] ?? p.status}{p.receipt_no ? ` · receipt ${p.receipt_no}` : ""}</li>))}</ul>}
        </section>
      ))}

      {open && (
        <>
          <section className={`${card} p-6`}>
            <h2 className="text-[17px] font-semibold">Accept this quote</h2>
            {q.terms && <div className="mt-3 max-h-56 overflow-y-auto whitespace-pre-wrap rounded-md border border-cx-line bg-cx-bg px-3 py-2 text-[13px] leading-5 text-cx-text-2">{q.terms}</div>}
            <form method="post" action={`/q/${token}/respond`} className="mt-4 space-y-3">
              <input type="hidden" name="kind" value="accept" />
              <div className="grid gap-3 sm:grid-cols-2">
                <div><label className={label} htmlFor="a-name">Your full name<Req /></label><input id="a-name" name="name" required minLength={2} maxLength={120} className={input} /></div>
                <div><label className={label} htmlFor="a-des">Your designation<Req /></label><input id="a-des" name="designation" required minLength={2} maxLength={120} placeholder="Principal, Registrar, Director..." className={input} /></div>
              </div>
              <label className="flex items-start gap-2 text-[14px] text-cx-text-2"><input type="checkbox" name="terms" value="yes" required className="mt-1" />
                <span>I accept this quote and the terms above on behalf of {q.institution}, and I am authorised to do so.<Req /></span></label>
              <p className="text-[12.5px] text-cx-muted">We record your name, designation, email, the time, your IP address and device as the record of acceptance.</p>
              <button className={primary}>Accept quote</button>
            </form>
          </section>
          <section className={`${card} grid gap-6 p-6 sm:grid-cols-2`}>
            <form method="post" action={`/q/${token}/respond`} className="space-y-2">
              <input type="hidden" name="kind" value="changes" />
              <h2 className="text-[15px] font-semibold">Ask for changes</h2>
              <label className={label} htmlFor="c-note">What should change<Req /></label>
              <textarea id="c-note" name="note" required minLength={3} maxLength={4000} rows={3} className={input} />
              <button className={ghost}>Send to our team</button>
            </form>
            <form method="post" action={`/q/${token}/respond`} className="space-y-2">
              <input type="hidden" name="kind" value="decline" />
              <h2 className="text-[15px] font-semibold">Decline</h2>
              <label className={label} htmlFor="d-note">Reason<Req /></label>
              <textarea id="d-note" name="note" required minLength={3} maxLength={4000} rows={3} className={input} />
              <button className={ghost}>Decline quote</button>
            </form>
          </section>
        </>
      )}
      {!open && !q.accepted && <Alert text={q.status === "changes_requested" ? "You asked for changes. We will send you a revised quote." : q.status === "declined" ? "You declined this quote." : `This quote is ${q.status.replace("_", " ")}.`} />}
    </Frame>
  );
}
