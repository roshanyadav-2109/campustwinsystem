import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { logAccess } from "@/lib/access";
import { ACCEPT_VIA, OFFER_STATUS, OFFER_TONE, type AdmitOptions, type OfferFull } from "@/lib/offers";
import { QUOTA, SEAT_CAT } from "@/lib/selection";
import { fmtDate } from "@/lib/format";
import { when } from "@/lib/leads";
import { PageHeader, Section, Status, Facts, inputCls, labelCls, btnGhost, btnPrimary, btnDanger, linkCls } from "@/components/ui";
import { Panel } from "@/components/panel";
import { Letter } from "@/components/dash/marks";
import { ActionForm, Submit } from "@/components/action-form";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { offerAction, admitOffer } from "../actions";
import { AdmitForm } from "./admit-form";
import { onPhone } from "@/phone/on-phone";
import { PhoneOffer } from "@/phone/offers/offer";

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
  const ended = ["declined", "expired", "withdrawn"].includes(o.status);
  // the road of an offer; one that ended early shows where it ended
  const steps: [string, string | null | undefined, boolean][] = [
    ["Made", o.created_at, true],
    ...(o.approved_at || o.status === "waiting_approval" ? [["Approved", o.approved_at, !!o.approved_at] as [string, string | null, boolean]] : []),
    ...(ended ? [
      ...(o.accepted_at ? [["Accepted", o.accepted_at, true] as [string, string, boolean]] : []),
      [OFFER_STATUS[o.status], o.decided_at, true] as [string, string | null, boolean],
    ] : [
      ["Accepted", o.accepted_at, ["accepted", "admitted"].includes(o.status)] as [string, string | null, boolean],
      ["Admitted", adm?.at ?? o.decided_at, o.status === "admitted"] as [string, string | null, boolean],
    ]),
  ];
  const name = a.full_name ?? "Unnamed";
  const canAccept = ctx.isCounsellor && o.status === "offered";
  const canApprove = ctx.isHead && o.status === "waiting_approval";
  const canWithdraw = ctx.isHead && ["waiting_approval", "offered", "accepted"].includes(o.status);
  const nextStep = o.status === "waiting_approval" ? "Approve the offer" : o.status === "offered" ? `Applicant to accept by ${fmtDate(o.expires_on)}`
    : o.status === "accepted" ? `Admit${o.admit_by ? ` by ${fmtDate(o.admit_by)}` : ""}` : o.status === "admitted" ? "Admitted" : "Closed";
  const more = (
    <>
      {["offered", "accepted", "admitted"].includes(o.status) && <a href={`/letter/offer/${o.id}`} target="_blank" rel="noopener" className={btnGhost}>Offer letter</a>}
        {canWithdraw && (
          <Panel button="Withdraw" title="Withdraw the offer" className={btnDanger}>
            <ActionForm action={offerAction} className="space-y-4">
              <input type="hidden" name="offer" value={o.id} /><input type="hidden" name="what" value="withdraw" /><input type="hidden" name="application" value={a.id} />
              <div><label htmlFor="why" className={labelCls}>Reason<span className="text-cx-bad" aria-hidden="true"> *</span></label>
                <input id="why" name="note" required minLength={3} maxLength={300} className={inputCls} /></div>
              <ConfirmSubmit message="Withdraw this offer? The seat is given up." className={btnDanger}>Withdraw the offer</ConfirmSubmit>
            </ActionForm>
          </Panel>
        )}
    </>
  );
  const studentFacts = (
    <Facts rows={[
                ["Application", <Link key="a" href={`/applications/${a.id}`} className={linkCls}>{a.app_no}</Link>],
                ["Date of birth", fmtDate(a.dob) || "Not given"],
                ["Email", <span key="e" className="break-all">{who?.email ?? "None"}</span>],
              ]} />
  );
  const hints = (
    <>
      {canApprove && <span className="block text-[12.5px] text-cx-text-2">Not by the person who made it, unless the account owner</span>}
              {canAccept && o.accept_fee > 0 && <span className="block text-[12.5px] text-cx-text-2">Seat fee ₹{o.accept_fee.toLocaleString("en-IN")}: <Link href={`/applications/${a.id}#offer`} className={linkCls}>record it first</Link>, that accepts the offer</span>}
              {ended && o.decision_note && <span className="block text-[12.5px] text-cx-text-2">{o.decision_note}</span>}
              {o.accepted_at && <span className="block text-[12.5px] text-cx-text-2">Accepted {ACCEPT_VIA[o.accepted_via ?? ""] ?? ""}</span>}
    </>
  );
  const acts = (
    <>
      {canApprove && (
                <ActionForm action={offerAction}>
                  <input type="hidden" name="offer" value={o.id} /><input type="hidden" name="what" value="approve" /><input type="hidden" name="application" value={a.id} />
                  <Submit className={btnPrimary} pending="Approving">Approve the offer</Submit>
                </ActionForm>
              )}
              {canAccept && (
                <ActionForm action={offerAction}>
                  <input type="hidden" name="offer" value={o.id} /><input type="hidden" name="what" value="accept" /><input type="hidden" name="application" value={a.id} />
                  <ConfirmSubmit message="Record that the applicant accepted this offer at the office?" className={btnGhost}>Accepted at the office</ConfirmSubmit>
                </ActionForm>
              )}
    </>
  );
  const admit = (
    <>
      {o.status === "admitted" && (
            <Section title="Admitted into CampusTwin">
              <Facts rows={[
                ...(op?.school ? [["Campus", op.school] as [string, React.ReactNode]] : []),
                ...(op?.class ? [["Class", op.class] as [string, React.ReactNode]] : []),
                ...(adm ? [["Admission number", adm.admission_no] as [string, React.ReactNode]] : []),
                ["Signs in with", <span key="s" className="break-all">{who?.email ?? "the applicant's email"}</span>],
                ["Admission fee bill", "Raised by Finance"],
              ]} />
            </Section>
          )}
          {ctx.isHead && o.status === "accepted" && (
            <Section title="Admit into CampusTwin" right={op?.linked && op.class ? <span className="text-[13px] text-cx-muted">{op.class}{op.school ? `, ${op.school}` : ""}</span> : undefined}>
              {op?.missing?.length ? (
                <ul className="mb-4 space-y-1 rounded-md bg-[#fff0df] px-4 py-3 text-[13px] text-cx-text">
                  {op.missing.map((m) => <li key={m}>{m}</li>)}
                </ul>
              ) : null}
              {!op?.linked ? (
                <p className="text-[13.5px] text-cx-text-2">This programme has no CampusTwin class yet. <Link href="/setup/programmes" className={linkCls}>Link it in Programmes</Link></p>
              ) : !op.sections.length ? (
                <p className="text-[13.5px] text-cx-text-2">Add a section to this class in CampusTwin first.</p>
              ) : (
                <AdmitForm action={admitOffer} offer={o.id} application={a.id} sections={op.sections} recent={op.recent_numbers} />
              )}
            </Section>
          )}
    </>
  );
  const offerFacts = (
    <Section title="Offer">
            <Facts rows={([
              ["Programme", p ? `${p.name}${p.campus ? `, ${p.campus}` : ""}` : ""],
              ["Quota", QUOTA[o.quota] ?? o.quota],
              ["Seat category", SEAT_CAT[o.seat_category] ?? o.seat_category],
              ["From the waiting list", o.made_by_kind === "waitlist" ? "Yes" : ""],
              ["Accept by", fmtDate(o.expires_on)],
              ["Complete admission by", fmtDate(o.admit_by)],
              ["Seat-acceptance fee", o.accept_fee ? `₹${o.accept_fee.toLocaleString("en-IN")}` : "None"],
              ["Scholarship", o.scholarship ?? ""],
              ["Concession", o.concession ? `₹${o.concession.toLocaleString("en-IN")}` : ""],
              ["Note on the letter", o.letter_note ?? ""],
            ] as [string, React.ReactNode][]).filter(([, v]) => v !== "" && v != null)} />
          </Section>
  );
  const phone = await onPhone();
  if (phone) {
    return (
      <PhoneOffer
        name={name} no={o.offer_no} chip={<Status tone={OFFER_TONE[o.status] ?? "off"}>{OFFER_STATUS[o.status] ?? o.status}</Status>} step={nextStep} hints={hints} acts={acts}
        steps={steps.map(([n, , done]) => [n, done])} ended={ended} admit={admit} offer={offerFacts} student={<Section title="Student">{studentFacts}</Section>} more={more}
      />
    );
  }

  return (
    <div>
      <PageHeader title="Offer" back={{ href: "/offers", label: "All offers" }}>
        {more}
      </PageHeader>
      <div className="grid items-start gap-4 lg:grid-cols-[330px_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <section className="edge rounded-xl bg-white p-5">
            <div className="flex items-center gap-3.5">
              <Letter name={name} size={56} />
              <div className="min-w-0"><h2 className="break-words text-[18px] font-semibold leading-6 tracking-[-0.01em]">{name}</h2><p className="text-[13px] text-cx-muted">{o.offer_no}</p></div>
            </div>
            <div className="mt-3.5"><Status tone={OFFER_TONE[o.status] ?? "off"}>{OFFER_STATUS[o.status] ?? o.status}</Status></div>
              <div className="mt-4 border-t border-cx-line pt-4">{studentFacts}</div>
          </section>
        </div>

        <div className="min-w-0 space-y-4">
          <section aria-label="Progress" className="edge overflow-x-auto rounded-xl bg-white px-3 py-5">
            <ol className="flex min-w-[320px]">
              {steps.map(([n, at, done], i) => {
                const bad = ended && i === steps.length - 1;
                return (
                  <li key={n} className="relative flex-1 text-center">
                    {i > 0 && <span aria-hidden="true" className={`absolute right-1/2 top-[13px] mr-[17px] h-[2px] w-[calc(100%-34px)] ${done ? "bg-cx-blue" : "bg-[#dfe3ec]"}`} />}
                    <span className={`relative mx-auto flex h-7 w-7 items-center justify-center rounded-full ${done ? (bad ? "bg-cx-bad" : n === "Admitted" ? "bg-[#16a765]" : "bg-cx-blue") + " text-white" : "bg-[#e9ecf3] text-[#8a90a0]"}`}>
                      {done ? <svg width="13" height="13" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d={bad ? "M3 3l6 6M9 3l-6 6" : "M2.5 6.4l2.4 2.3 4.6-5"} /></svg> : <span className="h-2 w-2 rounded-full bg-current" />}
                    </span>
                    <span className={`mt-2 block text-[13px] ${done ? "font-medium" : "text-cx-muted"}`}>{n}<span className="sr-only">{done ? ", done" : ", not yet"}</span></span>
                    <span className="block text-[12px] text-cx-muted">{done && at ? fmtDate(at.slice(0, 10)) : ""}</span>
                  </li>
                );
              })}
            </ol>
          </section>

          <div className="edge flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#e9f3fe] px-5 py-4">
            <div className="min-w-0">
              <span className="block text-[12.5px] text-cx-text-2">Next step</span>
              <span className="block text-[14.5px] font-semibold">{nextStep}</span>
              {hints}
            </div>
            <div className="flex flex-wrap gap-2">
              {acts}
            </div>
          </div>

          {admit}
          {offerFacts}
        </div>
      </div>
    </div>
  );
}
