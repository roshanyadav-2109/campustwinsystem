import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { logAccess } from "@/lib/access";
import { ACCEPT_VIA, OFFER_STATUS, OFFER_TONE, type AdmitOptions, type OfferFull } from "@/lib/offers";
import { QUOTA, SEAT_CAT } from "@/lib/selection";
import { fmtDate } from "@/lib/format";
import { when } from "@/lib/leads";
import { PageHeader, Section, Status, inputCls, labelCls, btnGhost, btnPrimary, btnDanger, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { offerAction, admitOffer } from "../actions";
import { AdmitForm } from "./admit-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Offer" };

export default async function OfferPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireOffice();
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) notFound();
  const db = loose(ctx.db);
  const { data } = await db.from("offer").select("*").eq("org_id", ctx.org.id).eq("id", Number(id)).maybeSingle();
  const o = data as OfferFull | null;
  if (!o) notFound();
  const [{ data: app }, { data: prog }, opts, { data: log }] = await Promise.all([
    db.from("application").select("id, app_no, full_name, dob, status, applicant_id, student_id").eq("id", o.application_id).maybeSingle(),
    db.from("programme").select("name, code, campus").eq("id", o.programme_id).maybeSingle(),
    ctx.isHead && ["accepted", "admitted"].includes(o.status) ? db.rpc("admit_options", { p_org: ctx.org.id, p_offer: o.id }) : Promise.resolve({ data: null }),
    o.status === "admitted" ? db.from("admit_log").select("admission_no, at").eq("offer_id", o.id).order("at", { ascending: false }).limit(1).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const a = app as { id: number; app_no: string; full_name: string | null; dob: string | null; status: string; applicant_id: number; student_id: number | null } | null;
  if (!a) notFound();
  const { data: who } = await db.from("applicant").select("email").eq("id", a.applicant_id).maybeSingle();
  await logAccess(ctx, "view", `offer:${o.id}`, o.offer_no);
  const p = prog as { name: string; code: string; campus: string | null } | null;
  const op = opts.data as AdmitOptions;
  const adm = log as { admission_no: string; at: string } | null;
  const row = (label: string, value: React.ReactNode) => (value === "" || value == null ? null : <div className="grid grid-cols-[170px_minmax(0,1fr)] gap-3 py-1.5"><dt className="text-[13px] text-cx-muted">{label}</dt><dd className="text-[13.5px] text-cx-text">{value}</dd></div>);
  const steps: { text: string; at: string | null }[] = [
    { text: `Offer made${o.made_by_kind === "waitlist" ? " from the waiting list" : ""}`, at: o.created_at },
    ...(o.approved_at ? [{ text: "Approved", at: o.approved_at }] : []),
    ...(o.accepted_at ? [{ text: `Accepted ${ACCEPT_VIA[o.accepted_via ?? ""] ?? ""}`.trim(), at: o.accepted_at }] : []),
    ...(o.status === "admitted" ? [{ text: `Admitted into CampusTwin${adm ? `, admission no ${adm.admission_no}` : ""}`, at: adm?.at ?? o.decided_at }] : []),
    ...(["declined", "expired", "withdrawn"].includes(o.status) ? [{ text: `${OFFER_STATUS[o.status]}${o.decision_note ? `: ${o.decision_note}` : ""}`, at: o.decided_at }] : []),
  ];
  const canAccept = ctx.isCounsellor && o.status === "offered";
  return (
    <div className="space-y-4">
      <PageHeader title={`Offer ${o.offer_no}`} sub={<><Status tone={OFFER_TONE[o.status] ?? "off"}>{OFFER_STATUS[o.status] ?? o.status}</Status></>}>
        <Link href="/offers" className={btnGhost}>All offers</Link>
        <Link href={`/applications/${a.id}`} className={btnGhost}>Application</Link>
        {["offered", "accepted", "admitted"].includes(o.status) && <a href={`/letter/offer/${o.id}`} target="_blank" rel="noopener" className={btnGhost}>Offer letter</a>}
      </PageHeader>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          <Section title="Offer">
            <dl>
              {row("Applicant", <Link href={`/applications/${a.id}`} className={linkCls}>{a.full_name ?? "Unnamed"} ({a.app_no})</Link>)}
              {row("Date of birth", fmtDate(a.dob))}
              {row("Programme", p ? `${p.name}${p.campus ? `, ${p.campus}` : ""}` : "")}
              {row("Quota", QUOTA[o.quota] ?? o.quota)}
              {row("Seat category", SEAT_CAT[o.seat_category] ?? o.seat_category)}
              {row("Accept by", fmtDate(o.expires_on))}
              {row("Complete admission by", fmtDate(o.admit_by))}
              {row("Seat-acceptance fee", o.accept_fee ? `₹${o.accept_fee.toLocaleString("en-IN")}` : "None")}
              {row("Scholarship", o.scholarship ?? "")}
              {row("Concession", o.concession ? `₹${o.concession.toLocaleString("en-IN")}` : "")}
              {row("Note on the letter", o.letter_note ?? "")}
            </dl>
          </Section>
          {o.status === "admitted" && (
            <Section title="Admitted into CampusTwin">
              <p className="text-[13.5px] text-cx-text">Admitted into CampusTwin{op?.school ? ` (${op.school})` : ""}{op?.class ? `, ${op.class}` : ""}{adm ? `, admission no ${adm.admission_no}` : ""}. The student signs in with {who?.email ?? "the applicant's email"}.</p>
              <p className="mt-1 text-[13px] text-cx-muted">Fees: Finance raises the admission fee bill.</p>
            </Section>
          )}
          {ctx.isHead && o.status === "accepted" && (
            <Section title="Admit into CampusTwin" desc={op?.linked ? `${op.class ?? "Class"}${op.school ? `, ${op.school}` : ""}` : undefined}>
              {op?.missing?.length ? (
                <ul className="mb-4 space-y-1 rounded-md border border-cx-line bg-cx-raised px-4 py-3 text-[13px] text-cx-text">
                  {op.missing.map((m) => <li key={m}>{m}</li>)}
                </ul>
              ) : null}
              {!op?.linked ? (
                <p className="text-[13.5px] text-cx-text-2">This programme is not linked to a CampusTwin class yet. <Link href="/setup/programmes" className={linkCls}>Link it in Programmes</Link>, then admit here.</p>
              ) : !op.sections.length ? (
                <p className="text-[13.5px] text-cx-text-2">The class has no sections in CampusTwin yet. Add one there, then admit here.</p>
              ) : (
                <AdmitForm action={admitOffer} offer={o.id} application={a.id} sections={op.sections} recent={op.recent_numbers} />
              )}
            </Section>
          )}
        </div>
        <div className="space-y-4">
          <Section title="Timeline">
            <ol className="space-y-3">
              {steps.map((s, i) => (
                <li key={i}><p className="text-[13.5px] text-cx-text">{s.text}</p>{s.at && <p className="text-[12.5px] text-cx-muted">{when(s.at)}</p>}</li>
              ))}
            </ol>
          </Section>
          {(ctx.isHead && ["waiting_approval", "offered", "accepted"].includes(o.status)) || canAccept ? (
            <Section title="Actions">
              <div className="space-y-4">
                {ctx.isHead && o.status === "waiting_approval" && (
                  <ActionForm action={offerAction}>
                    <input type="hidden" name="offer" value={o.id} /><input type="hidden" name="what" value="approve" /><input type="hidden" name="application" value={a.id} />
                    <Submit className={btnPrimary} pending="Approving">Approve the offer</Submit>
                    <p className="mt-1 text-[12.5px] text-cx-muted">Another admissions head, or the account owner, must approve an offer you made.</p>
                  </ActionForm>
                )}
                {canAccept && (
                  <ActionForm action={offerAction}>
                    <input type="hidden" name="offer" value={o.id} /><input type="hidden" name="what" value="accept" /><input type="hidden" name="application" value={a.id} />
                    <ConfirmSubmit message="Record that the applicant accepted this offer at the office?" className={btnGhost}>Record acceptance at the office</ConfirmSubmit>
                    {o.accept_fee > 0 && <p className="mt-1 text-[12.5px] text-cx-muted">There is a seat-acceptance fee of ₹{o.accept_fee.toLocaleString("en-IN")}. Record the fee first in the <Link href={`/applications/${a.id}#offer`} className={linkCls}>Offer section of the application</Link>: recording it accepts the offer.</p>}
                  </ActionForm>
                )}
                {ctx.isHead && ["waiting_approval", "offered", "accepted"].includes(o.status) && (
                  <ActionForm action={offerAction} className="space-y-2">
                    <input type="hidden" name="offer" value={o.id} /><input type="hidden" name="what" value="withdraw" /><input type="hidden" name="application" value={a.id} />
                    <div><label htmlFor="why" className={labelCls}>Withdraw the offer: reason<span className="text-cx-bad" aria-hidden="true"> *</span></label>
                      <input id="why" name="note" required minLength={3} maxLength={300} className={inputCls} /></div>
                    <ConfirmSubmit message="Withdraw this offer? The seat is given up." className={btnDanger}>Withdraw the offer</ConfirmSubmit>
                  </ActionForm>
                )}
              </div>
            </Section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
