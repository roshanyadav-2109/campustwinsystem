import Link from "next/link";
import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { STATUS_LABEL, missingItems } from "@/lib/student";
import { APPROVAL_LABEL } from "@/lib/resume";
import { Kpi, Section, kpiStrip, linkCls } from "@/components/ui";

// What is still missing from the student's placement profile (shown on My profile and on the student home).
export function StudentChecklist(props: { profile?: Record<string, unknown> | null; student?: Record<string, unknown> | null; documents?: unknown[]; resumes?: number }) {
  const miss = missingItems(props);
  if (!miss.length) return null;
  return (
    <div className="mb-4 rounded-md border border-cx-line bg-cx-card px-4 py-3 text-[13.5px] text-cx-text-2">
      <p className="font-medium text-cx-text">To get your profile ready for drives</p>
      <ul className="mt-1 list-disc pl-5">{miss.map((m) => <li key={m}>{m}</li>)}</ul>
    </div>
  );
}

// The student's part of the home page (package B). Package A's /home renders <StudentDashboard ctx={ctx} /> for students.
// Drives, applications, offers and tests are added by packages C, D and E on their own pages.
export async function StudentDashboard({ ctx }: { ctx: Ctx }) {
  const [{ data }, { data: mine }] = await Promise.all([
    loose(ctx.db).rpc("my_student_profile", { p_org: ctx.org.id }),
    loose(ctx.db).rpc("my_resumes", { p_org: ctx.org.id }),
  ]);
  if (!data) return null;
  const s = data.student as Record<string, unknown>;
  const docs = (data.documents ?? []) as { status: string }[];
  const reqs = (data.requests ?? []) as { status: string }[];
  const resumes = (mine ?? []) as { kind: string; title: string; is_default: boolean; approval: string }[];
  const def = resumes.find((r) => r.is_default);
  return (
    <div className="space-y-4">
      <div className={kpiStrip}>
        <Kpi label="Status" value={STATUS_LABEL[String(s.status)] ?? String(s.status)} />
        <Kpi label="CGPA" value={s.cgpa === null ? "—" : Number(s.cgpa).toFixed(2)} sub={`${s.active_backlogs ?? 0} active backlogs`} />
        <Kpi label="Resumes" value={resumes.length} sub={def ? `Default: ${def.title} (${APPROVAL_LABEL[def.approval] ?? def.approval})` : "No default yet"} />
        <Kpi label="Waiting for the office" value={docs.filter((d) => d.status === "pending").length + reqs.filter((r) => r.status === "pending").length} sub="documents and requests" />
      </div>
      <StudentChecklist profile={data.profile} student={s} documents={docs} resumes={resumes.length} />
      <Section title="Your placement profile">
        <p className="text-[13.5px] text-cx-text-2">
          Keep your <Link href="/s/profile" className={linkCls}>profile</Link> and <Link href="/s/resume" className={linkCls}>resumes</Link> up to date: companies see
          only what you agree to share for each drive, and your marks come from the institution record.
        </p>
      </Section>
    </div>
  );
}
