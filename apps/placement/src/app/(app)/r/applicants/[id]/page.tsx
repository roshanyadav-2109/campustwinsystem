import { notFound } from "next/navigation";
import { requireRecruiter } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fileUrl } from "@/lib/files";
import { APP_STATUS, RESULT_LABEL, appTone } from "@/lib/drive";
import { FIELD_LABEL, fieldText, type Applicant } from "@/lib/recruiter";
import type { ResumeView } from "@/lib/resume";
import { PageHeader, Section, Empty, Status, linkCls, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { recordOffer } from "../../actions";
import { ResumeDoc } from "@/components/resume-doc";

export const metadata = { title: "Applicant" };
export const dynamic = "force-dynamic";

type Detail = Applicant & { results: { round: string; seq: number; result: string; score: number | null }[] };

export default async function RecruiterApplicant({ params }: { params: Promise<{ id: string }> }) {
  const c = await requireRecruiter();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const L = loose(c.db);
  const [{ data, error }, home] = await Promise.all([L.rpc("r_applicant", { p_org: c.org.id, p_app: id }), L.rpc("r_home", { p_org: c.org.id })]);
  const canOffer = !!home.data?.can?.offers;
  if (error || !data) notFound();
  const a = data as Detail;
  let resume: ResumeView | null = null;
  if (a.resume === "built") {
    const r = await L.rpc("r_resume_view", { p_org: c.org.id, p_app: id });
    resume = (r.data as ResumeView | null) ?? null;
  }
  const shown = Object.keys(FIELD_LABEL).filter((f) => f !== "resume" && f !== "full_name" && fieldText(a, f));
  return (
    <div className="max-w-[900px] space-y-4">
      <PageHeader title={a.full_name ?? "Applicant"} sub={`${a.job} · applied ${new Date(a.applied_at).toLocaleDateString("en-IN")}`}>
        <Status tone={appTone(a.status)}>{APP_STATUS[a.status] ?? a.status}</Status>
      </PageHeader>
      <Section title="Details">
        <dl className="grid gap-x-6 gap-y-2 text-[13.5px] md:grid-cols-2">
          {shown.map((f) => <div key={f}><dt className="text-cx-muted">{FIELD_LABEL[f]}</dt><dd className="text-cx-text">{fieldText(a, f)}</dd></div>)}
          {a.email && <div><dt className="text-cx-muted">Email</dt><dd><a href={`mailto:${a.email}`} className={linkCls}>{a.email}</a></dd></div>}
          {a.phone && <div><dt className="text-cx-muted">Phone</dt><dd>{a.phone}</dd></div>}
        </dl>
        {!a.email && <p className="mt-3 text-[12.5px] text-cx-muted">Email and phone appear once the student is shortlisted and has agreed to share them.</p>}
      </Section>
      <Section title="Rounds">
        {a.results.length ? (
          <ul className="text-[13.5px]">{a.results.map((r) => <li key={r.seq}>Round {r.seq} ({r.round}): {RESULT_LABEL[r.result] ?? r.result}{r.score != null ? ` · ${r.score}` : ""}</li>)}</ul>
        ) : <Empty>No results yet.</Empty>}
      </Section>
      {canOffer && a.status === "shortlisted" && (
        <Section title="Record an offer">
          <ActionForm action={recordOffer} className="grid gap-3 md:grid-cols-3">
            <input type="hidden" name="app" value={id} />
            <div><label htmlFor="ot" className={labelCls}>Role</label><input id="ot" name="title" defaultValue={a.job} maxLength={150} className={inputCls} /></div>
            <div><label htmlFor="oc" className={labelCls}>CTC (₹ a year; stipend a month for internships)</label><input id="oc" name="ctc" inputMode="numeric" required className={inputCls} /></div>
            <div><label htmlFor="ol" className={labelCls}>Location</label><input id="ol" name="location" maxLength={150} className={inputCls} /></div>
            <div><label htmlFor="oj" className={labelCls}>Joining date</label><input id="oj" name="joining" type="date" className={inputCls} /></div>
            <div><label htmlFor="oa" className={labelCls}>Answer by</label><input id="oa" name="accept_by" type="date" className={inputCls} /></div>
            <div className="flex items-end"><Submit className={btnPrimary}>Record offer</Submit></div>
          </ActionForm>
        </Section>
      )}
      <Section title="Resume">
        <div id="resume">
          {a.resume === "file" ? <a href={fileUrl("r_resume", id)} className={linkCls}>Download the PDF resume</a>
            : resume ? <div className="rounded border border-cx-line bg-white p-6 text-neutral-900"><ResumeDoc r={resume} /></div>
            : <Empty>The student has not shared a resume with your company.</Empty>}
        </div>
      </Section>
    </div>
  );
}
