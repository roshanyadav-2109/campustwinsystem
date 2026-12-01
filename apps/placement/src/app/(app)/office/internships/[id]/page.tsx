import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fileUrl } from "@/lib/files";
import { fmtDate, fmtWhen } from "@/lib/format";
import { BREAKUP, INTERN_STATUS, lpa } from "@/lib/offer";
import { PageHeader, Section, Status, inputCls, inputBase, labelCls, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { LetterUpload } from "../../offers/letter-upload";
import { saveInternship, internshipStatus, internshipFeedback, convertPpo } from "../../offers/actions";

export const metadata = { title: "Internship" };
export const dynamic = "force-dynamic";

type Fb = { technical?: number; communication?: number; teamwork?: number; punctuality?: number; overall?: number; strengths?: string; improve?: string; would_hire?: boolean };
type I = { id: number; offer_id: number | null; title: string; stipend: number | null; start_on: string | null; end_on: string | null; status: string; status_reason: string | null;
  mentor: string | null; feedback: Fb | null; feedback_at: string | null; completion_letter_key: string | null; ppo_offer_id: number | null;
  student: { full_name: string; roll_number: string; programme: string | null } | null; company: { name: string } | null };
const RATINGS: [keyof Fb, string][] = [["technical", "Technical"], ["communication", "Communication"], ["teamwork", "Teamwork"], ["punctuality", "Punctuality"], ["overall", "Overall"]];

export default async function InternshipPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const ctx = await getCtx();
  if (!ctx.isStaff && !ctx.isFaculty) redirect("/home");
  const { db, org, isStaff, readOnly } = ctx;
  const { data } = await loose(db).from("internship").select(`id, offer_id, title, stipend, start_on, end_on, status, status_reason, mentor, feedback, feedback_at,
    completion_letter_key, ppo_offer_id, student:student(full_name, roll_number, programme), company:company(name)`).eq("org_id", org.id).eq("id", Number(id)).maybeSingle();
  const i = data as I | null;
  if (!i) notFound();
  const canWrite = isStaff && !readOnly;
  const fb = i.feedback ?? {};
  return (
    <div className="max-w-[960px] space-y-4">
      <PageHeader title={`${i.student?.full_name ?? "Student"}: ${i.company?.name ?? ""}`} sub={`${i.title} · ${i.student?.roll_number ?? ""} ${i.student?.programme ?? ""}`}>
        <Link className={btnGhost} href="/office/internships">All internships</Link>
      </PageHeader>
      <Section title="Internship">
        <p className="mb-3"><Status tone={INTERN_STATUS[i.status]?.tone ?? "off"}>{INTERN_STATUS[i.status]?.label ?? i.status}</Status>{i.status_reason && <span className="ml-2 text-[13px] text-cx-muted">{i.status_reason}</span>}
          {i.offer_id && <Link className={`${linkCls} ml-3 text-[13px]`} href={`/office/offers/${i.offer_id}`}>Internship offer</Link>}
          {i.ppo_offer_id && <Link className={`${linkCls} ml-3 text-[13px]`} href={`/office/offers/${i.ppo_offer_id}`}>Pre-placement offer</Link>}</p>
        {canWrite ? (
          <ActionForm action={saveInternship} className="grid gap-3 md:grid-cols-3">
            <input type="hidden" name="id" value={i.id} />
            <div><label className={labelCls} htmlFor="t">Role / title</label><input id="t" name="title" defaultValue={i.title} required maxLength={150} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="s">Stipend per month (Rs)</label><input id="s" name="stipend" inputMode="numeric" defaultValue={i.stipend ?? ""} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="m">Mentor</label><input id="m" name="mentor" defaultValue={i.mentor ?? ""} maxLength={150} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="sd">Starts</label><input id="sd" name="start" type="date" defaultValue={i.start_on ?? ""} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="ed">Ends</label><input id="ed" name="end" type="date" defaultValue={i.end_on ?? ""} className={inputCls} /></div>
            <div className="flex items-end"><Submit className={btnPrimary}>Save</Submit></div>
          </ActionForm>
        ) : (
          <p className="text-[13.5px] text-cx-text-2">{i.stipend != null ? `${lpa(i.stipend)} a month` : "Stipend not recorded"} · {fmtDate(i.start_on) || "-"} to {fmtDate(i.end_on) || "-"}{i.mentor ? ` · mentor ${i.mentor}` : ""}</p>
        )}
        {canWrite && (
          <ActionForm action={internshipStatus} className="mt-4 flex flex-wrap items-end gap-2 border-t border-cx-line pt-4">
            <input type="hidden" name="id" value={i.id} />
            <div><label className={labelCls} htmlFor="st">State</label><select id="st" name="status" defaultValue={i.status} className={inputBase}>{Object.entries(INTERN_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
            <div className="min-w-[240px] flex-1"><label className={labelCls} htmlFor="sr">Reason (needed when it ended early)</label><input id="sr" name="reason" maxLength={500} className={inputCls} /></div>
            <Submit className={btnGhost}>Change state</Submit>
          </ActionForm>
        )}
      </Section>

      <Section title="Company feedback" desc={i.feedback_at ? `Last given ${fmtWhen(i.feedback_at)}. The company can also give it from the recruiter portal.` : "The company can give it from the recruiter portal, or the office records it here."}>
        {canWrite ? (
          <ActionForm action={internshipFeedback} className="grid gap-3 md:grid-cols-5">
            <input type="hidden" name="id" value={i.id} />
            {RATINGS.map(([k, v]) => <div key={k}><label className={labelCls} htmlFor={`f${k}`}>{v} (1 to 5)</label><input id={`f${k}`} name={k} inputMode="numeric" defaultValue={fb[k] != null ? String(fb[k]) : ""} className={inputCls} /></div>)}
            <div className="md:col-span-2"><label className={labelCls} htmlFor="fs">Strengths</label><input id="fs" name="strengths" defaultValue={fb.strengths ?? ""} maxLength={2000} className={inputCls} /></div>
            <div className="md:col-span-2"><label className={labelCls} htmlFor="fi">To improve</label><input id="fi" name="improve" defaultValue={fb.improve ?? ""} maxLength={2000} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="fw">Would hire</label><select id="fw" name="would_hire" defaultValue={fb.would_hire == null ? "" : fb.would_hire ? "yes" : "no"} className={inputCls}><option value="">Not said</option><option value="yes">Yes</option><option value="no">No</option></select></div>
            <div><Submit className={btnPrimary}>Save feedback</Submit></div>
          </ActionForm>
        ) : (
          <p className="text-[13.5px] text-cx-text-2">{RATINGS.filter(([k]) => fb[k] != null).map(([k, v]) => `${v} ${fb[k]}/5`).join(" · ") || "No feedback yet."}</p>
        )}
      </Section>

      <Section title="Completion letter">
        <div className="flex flex-wrap items-center gap-3">
          {i.completion_letter_key ? <a className={linkCls} href={fileUrl("internship_letter", i.id)}>Completion letter</a> : <span className="text-[13.5px] text-cx-muted">No letter yet.</span>}
          {canWrite && <LetterUpload kind="internship" id={i.id} label={i.completion_letter_key ? "Replace letter" : "Upload letter"} />}
        </div>
      </Section>

      {canWrite && !i.ppo_offer_id && (
        <Section title="Pre-placement offer" desc="Turns this internship into a PPO. The student accepts it in their login, and the placement policy applies then (for example one PPO per session).">
          <ActionForm action={convertPpo} className="grid gap-3 md:grid-cols-3">
            <input type="hidden" name="id" value={i.id} />
            <div><label className={labelCls} htmlFor="pt">Role / title</label><input id="pt" name="title" defaultValue={i.title} maxLength={150} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="pc">Total CTC per year (Rs)</label><input id="pc" name="ctc" inputMode="numeric" required className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="pl">Location</label><input id="pl" name="location" maxLength={150} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="pj">Joining date</label><input id="pj" name="joining" type="date" className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="pa">Accept by</label><input id="pa" name="accept_by" type="date" className={inputCls} /></div>
            <div />
            {BREAKUP.map(([k, v]) => <div key={k}><label className={labelCls} htmlFor={`pb_${k}`}>{v}</label><input id={`pb_${k}`} name={`b_${k}`} inputMode="numeric" className={inputCls} /></div>)}
            <div className="md:col-span-3"><Submit className={btnPrimary}>Make the pre-placement offer</Submit></div>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
