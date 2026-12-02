import Link from "next/link";
import { requireStudent } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { RULE_LABEL } from "@/lib/eligibility";
import { APP_STATUS, JOB_KIND, WORK_MODE, appTone, ctcText, istShort } from "@/lib/drive";
import { PageHeader, Section, Empty, Status, linkCls, inputBase, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { SelectAll } from "@/components/bulk";
import { applyJob } from "./actions";

export const metadata = { title: "Drives and jobs" };
export const dynamic = "force-dynamic";

type Job = { job_id: number; title: string; kind: string; company: string; location: string | null; work_mode: string; ctc_min: number | null; ctc_max: number | null;
  stipend: number | null; drive_id: number | null; drive_status: string | null; deadline: string | null; starts_on: string | null; ok: boolean; failed: string[];
  application_id: number | null; application_status: string | null; can_apply: boolean; open: boolean };

// The student's list: open jobs with whether they qualify (and why not), deadlines, and one-press apply with a chosen resume.
export default async function StudentDrives({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const c = await requireStudent();
  const showAll = (await searchParams).all === "1";
  const L = loose(c.db);
  const [jobs, built, files, settings] = await Promise.all([
    L.rpc("my_jobs", { p_org: c.org.id }),
    L.from("resume").select("id, title, approval, is_default").eq("student_id", c.studentId).order("updated_at", { ascending: false }),
    L.from("resume_file").select("id, title, approval, is_default").eq("student_id", c.studentId).order("created_at", { ascending: false }),
    L.from("student_settings").select("require_resume_approval").eq("org_id", c.org.id).maybeSingle(),
  ]);
  const all = ((jobs.data ?? []) as Job[]).filter((j) => j.open || j.application_id);
  const list = showAll ? all : all.filter((j) => j.ok || j.application_id);
  const hidden = all.length - list.length;
  const needApproved = !!settings.data?.require_resume_approval;
  const resumes = [
    ...((built.data ?? []) as { id: number; title: string; approval: string; is_default: boolean }[]).map((r) => ({ v: `built:${r.id}`, label: r.title, ok: r.approval === "approved", def: r.is_default })),
    ...((files.data ?? []) as { id: number; title: string; approval: string; is_default: boolean }[]).map((r) => ({ v: `file:${r.id}`, label: `${r.title} (PDF)`, ok: r.approval === "approved", def: r.is_default })),
  ].filter((r) => !needApproved || r.ok);
  const def = resumes.find((r) => r.def)?.v ?? resumes[0]?.v ?? "";
  return (
    <div className="max-w-[960px] space-y-4">
      <PageHeader title="Drives and jobs" sub="Jobs you qualify for. Apply before the registration closes.">
        <Link href="/s/applications" className={linkCls}>My applications</Link>
      </PageHeader>
      {needApproved && !resumes.length && (
        <p role="status" className="rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13.5px] text-cx-text-2">The placement office needs an approved resume before you apply. <Link href="/s/resume" className={linkCls}>Make or upload one</Link> and send it for approval.</p>
      )}
      <Section title={`Open jobs (${list.length})`} flush right={hidden > 0 || showAll ? <Link href={showAll ? "?" : "?all=1"} className={linkCls}>{showAll ? "Only jobs I qualify for" : `Also show ${hidden} I do not qualify for`}</Link> : undefined}>
        {list.length ? (
          <ul className="divide-y divide-cx-line">
            {list.map((j) => (
              <li key={j.job_id} className="space-y-1.5 px-5 py-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-[14.5px] font-medium text-cx-text">{j.title} <span className="font-normal text-cx-muted">· {j.company}</span></p>
                    <p className="text-[13px] text-cx-text-2">{JOB_KIND[j.kind]} · {ctcText(j)}{j.location ? ` · ${j.location}` : ""} · {WORK_MODE[j.work_mode]}{j.starts_on ? ` · drive ${fmtDate(j.starts_on)}` : ""}</p>
                    {j.deadline && <p className="text-[12.5px] text-cx-muted">Registration closes {istShort(j.deadline)}</p>}
                  </div>
                  {j.application_status && j.application_status !== "withdrawn" ? <Status tone={appTone(j.application_status)}>{APP_STATUS[j.application_status]}</Status>
                    : !j.ok ? <span className="text-[12.5px] text-cx-bad">Not eligible</span> : null}
                </div>
                {!j.ok && <p className="text-[12.5px] text-cx-muted">{j.failed.map((k) => RULE_LABEL[k] ?? k).join("; ")}</p>}
                {j.can_apply && j.open && (
                  <ActionForm action={applyJob} className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="job" value={j.job_id} />
                    {j.drive_id && <input type="hidden" name="drive" value={j.drive_id} />}
                    {resumes.length > 0 ? (
                      <select name="resume" defaultValue={def} className={inputBase + " max-w-64"} aria-label="Resume to send">
                        {!needApproved && <option value="">No resume</option>}
                        {resumes.map((r) => <option key={r.v} value={r.v}>{r.label}</option>)}
                      </select>
                    ) : <input type="hidden" name="resume" value="" />}
                    {j.drive_id && (
                      <span className="flex basis-full flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-cx-text-2">
                        <span>Share with {j.company} for this drive:</span>
                        <label className="flex items-center gap-1.5 font-medium"><SelectAll name="share" label="Share all three" /> Share all three</label>
                        <label className="flex items-center gap-1.5"><input type="checkbox" name="share" value="profile_share" /> Profile and marks</label>
                        <label className="flex items-center gap-1.5"><input type="checkbox" name="share" value="resume_share" /> Resume</label>
                        <label className="flex items-center gap-1.5"><input type="checkbox" name="share" value="contact_share" /> Phone and email (after shortlisting)</label>
                      </span>
                    )}
                    <Submit className={btnPrimary} pending="Applying">{j.application_status === "withdrawn" ? "Apply again" : "Apply"}</Submit>
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        ) : <Empty>No open jobs for you right now. New drives appear here when the placement office opens them.</Empty>}
      </Section>
    </div>
  );
}
