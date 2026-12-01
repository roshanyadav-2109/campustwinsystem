import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { headers } from "next/headers";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fileUrl } from "@/lib/files";
import { fmtDate, fmtWhen } from "@/lib/format";
import { BREAKUP, OFFER_KIND, OFFER_STATUS, lpa } from "@/lib/offer";
import { PATH_LABEL, TIER_LABEL } from "@/lib/policy";
import { PageHeader, Section, Status, inputCls, inputBase, labelCls, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { LetterUpload } from "../letter-upload";
import { updateOffer, decideForStudent, setOfferStatus, verifyOffer } from "../actions";

export const metadata = { title: "Offer" };
export const dynamic = "force-dynamic";

type Check = { allowed?: boolean; reason?: string; tier?: string; path?: string; policy_name?: string; held?: number; at?: string } | null;
type Offer = { id: number; student_id: number; company_id: number; application_id: number | null; internship_id: number | null; kind: string; title: string;
  ctc_total: number | null; ctc_breakup: Record<string, number | string>; location: string | null; joining_date: string | null; offered_on: string; accept_by: string | null;
  status: string; source: string; letter_key: string | null; letter_name: string | null; policy_check: Check; accept_check: Check; decided_at: string | null;
  decided_device: string | null; on_behalf_reason: string | null; status_reason: string | null; joined_on: string | null; verified_at: string | null; note: string | null; created_at: string;
  student: { full_name: string; roll_number: string; programme: string | null; batch_year: number | null } | null; company: { name: string } | null };

function CheckLine({ title, c }: { title: string; c: Check }) {
  if (!c) return null;
  return (
    <p className="text-[13.5px] text-cx-text-2"><span className="font-medium text-cx-text">{title}:</span>{" "}
      <Status tone={c.allowed ? "ok" : "bad"}>{c.allowed ? "within the policy" : "outside the policy"}</Status> {c.reason}
      <span className="ml-1 text-[12px] text-cx-faint">({[c.policy_name ?? "defaults", c.tier ? TIER_LABEL[c.tier] : null, c.path ? PATH_LABEL[c.path] : null, c.at ? fmtWhen(c.at) : null].filter(Boolean).join(", ")})</span></p>
  );
}

export default async function OfferPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const ctx = await getCtx();
  if (!ctx.isStaff && !ctx.isFaculty) redirect("/home");
  const { db, org, isStaff, readOnly } = ctx;
  const l = loose(db);
  const { data } = await l.from("offer").select(`id, student_id, company_id, application_id, internship_id, kind, title, ctc_total, ctc_breakup, location, joining_date, offered_on,
    accept_by, status, source, letter_key, letter_name, policy_check, accept_check, decided_at, decided_device, on_behalf_reason, status_reason, joined_on, verified_at, created_at,
    student:student(full_name, roll_number, programme, batch_year), company:company(name)`).eq("org_id", org.id).eq("id", Number(id)).maybeSingle();
  if (!data) notFound();
  // the office's note is not readable from the table (review L14): plc.offer_office_detail
  const { data: extra } = await l.rpc("offer_office_detail", { p_offer: Number(id) });
  const o = { ...(data as object), note: (extra as { note?: string | null } | null)?.note ?? null } as Offer;
  const canWrite = isStaff && !readOnly;
  let verifyLink: string | null = null;
  if (isStaff) {
    const { data: tok } = await l.rpc("offer_verify_token", { p_offer: o.id });
    const host = (await headers()).get("host");
    if (typeof tok === "string" && host) verifyLink = `https://${host}/v/${tok}`;
  }
  const st = OFFER_STATUS[o.status];
  const parts = BREAKUP.filter(([k]) => o.ctc_breakup?.[k] != null);

  return (
    <div className="max-w-[960px] space-y-4">
      <PageHeader title={`${o.student?.full_name ?? "Student"}: ${o.company?.name ?? ""}`} sub={`${OFFER_KIND[o.kind]} · ${o.title} · recorded ${fmtDate(o.created_at.slice(0, 10))} by ${o.source === "recruiter" ? "the company" : "the placement office"}`}>
        <Link className={btnGhost} href="/office/offers">All offers</Link>
      </PageHeader>

      <Section title="Offer">
        <dl className="grid gap-x-6 gap-y-2 text-[13.5px] md:grid-cols-2">
          <div><dt className="text-cx-muted">Student</dt><dd className="text-cx-text">{o.student?.full_name} ({o.student?.roll_number}) {o.student?.programme} {o.student?.batch_year}</dd></div>
          <div><dt className="text-cx-muted">State</dt><dd><Status tone={st?.tone ?? "off"}>{st?.label ?? o.status}</Status>{o.status_reason && <span className="ml-2 text-cx-muted">{o.status_reason}</span>}</dd></div>
          <div><dt className="text-cx-muted">{o.kind === "internship" ? "Stipend per month" : "Total CTC per year"}</dt><dd className="text-cx-text">{lpa(o.ctc_total)}{o.verified_at ? <span className="ml-2"><Status tone="ok">verified</Status></span> : null}</dd></div>
          <div><dt className="text-cx-muted">Location</dt><dd className="text-cx-text">{o.location ?? "-"}</dd></div>
          <div><dt className="text-cx-muted">Offered on</dt><dd className="text-cx-text">{fmtDate(o.offered_on)}</dd></div>
          <div><dt className="text-cx-muted">Accept by</dt><dd className="text-cx-text">{fmtDate(o.accept_by) || "-"}</dd></div>
          <div><dt className="text-cx-muted">Joining date</dt><dd className="text-cx-text">{fmtDate(o.joining_date) || "-"}{o.joined_on && ` (joined ${fmtDate(o.joined_on)})`}</dd></div>
          <div><dt className="text-cx-muted">Decision</dt><dd className="text-cx-text">{o.decided_at ? `${fmtWhen(o.decided_at)}${o.decided_device ? `, ${o.decided_device}` : ""}` : "-"}{o.on_behalf_reason && <div className="text-[12.5px] text-cx-muted">By the office: {o.on_behalf_reason}</div>}</dd></div>
        </dl>
        {parts.length > 0 && (
          <div className="mt-4 border-t border-cx-line pt-3">
            <p className="mb-1 text-[12.5px] font-medium text-cx-muted">CTC breakup</p>
            <ul className="grid gap-1 text-[13.5px] text-cx-text-2 md:grid-cols-3">{parts.map(([k, v]) => <li key={k}>{v}: {lpa(o.ctc_breakup[k] as number)}</li>)}</ul>
            {o.ctc_breakup?.benefits && <p className="mt-1 text-[13px] text-cx-text-2">Benefits: {String(o.ctc_breakup.benefits)}</p>}
          </div>
        )}
        {o.note && <p className="mt-3 text-[13px] text-cx-muted">Note: {o.note}</p>}
        <div className="mt-4 space-y-1 border-t border-cx-line pt-3">
          <CheckLine title="When issued" c={o.policy_check} />
          <CheckLine title="When accepted" c={o.accept_check} />
        </div>
      </Section>

      <Section title="Letter" desc="PDF up to 5 MB, kept in private storage; downloads are logged.">
        <div className="flex flex-wrap items-center gap-3">
          {o.letter_key ? <a className={linkCls} href={fileUrl("offer_letter", o.id)}>{o.letter_name ?? "Offer letter"}</a> : <span className="text-[13.5px] text-cx-muted">No letter yet.</span>}
          {canWrite && <LetterUpload kind="offer" id={o.id} label={o.letter_key ? "Replace letter" : "Upload letter"} />}
          {canWrite && (o.status === "accepted" || o.status === "joined") && (
            <ActionForm action={verifyOffer}><input type="hidden" name="id" value={o.id} /><input type="hidden" name="verified" value={o.verified_at ? "0" : "1"} />
              <Submit className={btnGhost}>{o.verified_at ? "Remove verification" : "Mark letter and CTC verified"}</Submit></ActionForm>
          )}
        </div>
        <p className="mt-2 text-[12.5px] text-cx-muted">Salary figures in reports use only verified offers.</p>
        {verifyLink && (
          <p className="mt-3 text-[13px] text-cx-text-2">Public check link (shows name, company, role, date and valid or not; nothing else): <code className="break-all text-[12.5px]">{verifyLink}</code></p>
        )}
      </Section>

      {canWrite && o.status === "issued" && (
        <>
          <Section title="Change the terms" desc="Possible while the student has not decided.">
            <ActionForm action={updateOffer} className="space-y-3">
              <input type="hidden" name="id" value={o.id} />
              <div className="grid gap-3 md:grid-cols-3">
                <div><label className={labelCls} htmlFor="ut">Role / title</label><input id="ut" name="title" defaultValue={o.title} maxLength={150} className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="uc">CTC (Rs)</label><input id="uc" name="ctc" inputMode="numeric" defaultValue={o.ctc_total ?? ""} className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="ul">Location</label><input id="ul" name="location" defaultValue={o.location ?? ""} maxLength={150} className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="uj">Joining date</label><input id="uj" name="joining" type="date" defaultValue={o.joining_date ?? ""} className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="ua">Accept by</label><input id="ua" name="accept_by" type="date" defaultValue={o.accept_by ?? ""} className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="un">Note</label><input id="un" name="note" defaultValue={o.note ?? ""} maxLength={1000} className={inputCls} /></div>
                {BREAKUP.map(([k, v]) => <div key={k}><label className={labelCls} htmlFor={`ub_${k}`}>{v}</label><input id={`ub_${k}`} name={`b_${k}`} inputMode="numeric" defaultValue={o.ctc_breakup?.[k] != null ? String(o.ctc_breakup[k]) : ""} className={inputCls} /></div>)}
                <div className="md:col-span-3"><label className={labelCls} htmlFor="ub_benefits">Benefits</label><input id="ub_benefits" name="b_benefits" defaultValue={o.ctc_breakup?.benefits != null ? String(o.ctc_breakup.benefits) : ""} maxLength={500} className={inputCls} /></div>
              </div>
              <Submit className={btnPrimary}>Save changes</Submit>
            </ActionForm>
          </Section>
          <Section title="Decide on the student's behalf" desc="Only when the student cannot use their login. The reason is kept with the offer and in the audit trail; the policy still applies.">
            <ActionForm action={decideForStudent} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="id" value={o.id} />
              <div className="min-w-[280px] flex-1"><label className={labelCls} htmlFor="dr">Reason</label><input id="dr" name="reason" required minLength={3} maxLength={500} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="dd">Decision</label>
                <select id="dd" name="decision" defaultValue="" required className={inputBase}><option value="" disabled>Choose</option><option value="accept">Accept for the student</option><option value="decline">Decline for the student</option></select></div>
              <Submit className={btnGhost}>Record decision</Submit>
            </ActionForm>
          </Section>
        </>
      )}

      {canWrite && ["issued", "accepted"].includes(o.status) && (
        <Section title="Afterwards" desc="Joined is confirmed by the office. Revoking or marking as not joined needs a reason; a placed student with no other accepted offer becomes active again.">
          <ActionForm action={setOfferStatus} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="id" value={o.id} />
            <div><label className={labelCls} htmlFor="ss">What happened</label>
              <select id="ss" name="status" className={inputBase}>
                {o.status === "accepted" && <option value="joined">Joined</option>}
                {o.status === "accepted" && <option value="reneged">Did not join</option>}
                <option value="revoked">Company revoked the offer</option>
              </select></div>
            <div><label className={labelCls} htmlFor="sj">Joined on</label><input id="sj" name="joined_on" type="date" className={inputBase} /></div>
            <div className="min-w-[240px] flex-1"><label className={labelCls} htmlFor="sr">Reason</label><input id="sr" name="reason" maxLength={500} className={inputCls} /></div>
            <Submit className={btnGhost}>Save</Submit>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
