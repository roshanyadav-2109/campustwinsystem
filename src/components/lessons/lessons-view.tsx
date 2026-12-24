import Link from "@/components/ui/hover-link";
import { getSession, getCurrentYear } from "@/lib/session";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { chosenChildCookie } from "@/lib/chosen-child-server";
import { getMyChildren } from "@/lib/data/analytics";
import { Feed, Progress, Resources, type FeedRow, type ProgressRow } from "@/components/lessons/lessons";
import { LessonsTeacher } from "@/components/teacher/lessons-teacher";
import { StudentTopics } from "@/components/student/topics";
import { Empty, PageHead } from "@/ui/parts";
import { istToday } from "@/lib/clock";

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
type Pair = { section_id: number; subject_id: number; label: string; section: string; subject: string; class_id: number | null };

// Lessons: for each subject, what every lecture covered, the material shared, and how far the syllabus has got.
// Teachers log lessons and keep the syllabus; students and parents follow along.
// `embedded`: shown as the "Topics and materials" tab of a college student's "Attendance and topics" page.
export async function LessonsView({ sp, embedded = false }: { sp: Record<string, string | string[] | undefined>; embedded?: boolean }) {
  const [session, year] = await Promise.all([getSession(), getCurrentYear()]);
  if (!session || !year) return null;
  const supabase = await createClient();
  const isStaff = session.role === "staff";
  let student: number | null = null, kids: { id: number; name: string }[] = [];
  let pairs: Pair[] = [];
  if (isStaff) {
    // the teacher's own subjects; the office and the head can open any section's subjects
    const q = supabase.from("teacher_allotment").select("section_id, subject_id, section:section_id(name, class_id, class:class_id(name)), subject:subject_id(name)").eq("academic_year_id", year.id).not("subject_id", "is", null);
    const { data } = session.seesAll ? await q.limit(2000) : await q.eq("staff_id", session.staffId ?? 0);
    pairs = ((data ?? []) as unknown as { section_id: number; subject_id: number; section: { name: string; class_id: number; class: { name: string } | null } | null; subject: { name: string } | null }[])
      .map((r) => ({ section_id: r.section_id, subject_id: r.subject_id, class_id: r.section?.class_id ?? null, label: `${r.subject?.name ?? ""} ${r.section?.class?.name ?? ""}-${r.section?.name ?? ""}`,
        section: `${r.section?.class?.name ?? ""}-${r.section?.name ?? ""}`, subject: r.subject?.name ?? "" }));
  } else {
    if (session.role === "guardian") { kids = (await getMyChildren()).map((k) => ({ id: k.id, name: k.full_name })); const asked = Number(one(sp.child)) || await chosenChildCookie(); student = (kids.find((k) => k.id === asked) ?? kids[0])?.id ?? null; }
    else student = session.studentId;
    if (student) {
      const { data } = await supabase.rpc("lesson_subjects" as never, { p_student: student } as never);
      pairs = ((data ?? []) as unknown as { section_id: number; subject_id: number; subject: string; class_id: number }[]).map((r) => ({ section_id: r.section_id, subject_id: r.subject_id, class_id: r.class_id, label: r.subject, section: "", subject: r.subject }));
    }
  }
  const uniq = [...new Map(pairs.map((p) => [`${p.section_id}:${p.subject_id}`, p])).values()].sort((a, b) => a.label.localeCompare(b.label));
  const key = one(sp.p);
  const cur = uniq.find((p) => `${p.section_id}:${p.subject_id}` === key) ?? uniq[0];
  const [{ data: feed }, { data: prog }, { data: res }] = cur
    ? await Promise.all([
        supabase.rpc("lesson_feed" as never, { p_section: cur.section_id, p_subject: cur.subject_id, p_student: student } as never),
        supabase.rpc("syllabus_progress" as never, { p_section: cur.section_id, p_subject: cur.subject_id } as never),
        supabase.rpc("lesson_resources" as never, { p_section: cur.section_id, p_subject: cur.subject_id } as never),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }];
  const resources = (res ?? []) as unknown as { id: number; title: string; url: string | null; file: boolean; on_date: string }[];
  const today = istToday();
  const qs = (p: Pair) => `?${embedded ? "tab=topics&" : ""}p=${p.section_id}:${p.subject_id}${student && session.role === "guardian" ? `&child=${student}` : ""}`;
  // staff have one screen; the head and the office choose any class first and then its subject, a teacher their own classes
  if (isStaff) {
    if (!cur) return <div><PageHead title="Lessons" /><Empty icon="classes" title="No subjects yet" line={session.seesAll ? "They show once teachers are given classes." : "They show once the office gives you a class."} /></div>;
    const sections = [...new Map(uniq.map((p) => [p.section_id, p])).values()].sort((a, b) => a.section.localeCompare(b.section, "en", { numeric: true }));
    return (
      <LessonsTeacher key={`${cur.section_id}:${cur.subject_id}`} sectionId={cur.section_id} subjectId={cur.subject_id} classId={cur.class_id}
        classes={session.seesAll ? sections.map((p) => ({ href: qs(uniq.find((x) => x.section_id === p.section_id && x.subject_id === cur.subject_id) ?? p), label: p.section, active: p.section_id === cur.section_id })) : uniq.map((p) => ({ href: qs(p), label: p.label, active: p === cur }))}
        subjects={session.seesAll ? uniq.filter((p) => p.section_id === cur.section_id).map((p) => ({ href: qs(p), label: p.subject, active: p === cur })) : undefined}
        feed={(feed ?? []) as unknown as FeedRow[]} progress={(prog ?? []) as unknown as ProgressRow[]} resources={resources} today={today} higherEd={!!session.school.higherEd}
        otherSections={session.isAdminScope ? [] : uniq.filter((p) => p.subject_id === cur.subject_id && p.section_id !== cur.section_id).map((p) => ({ id: p.section_id, label: p.label }))} />
    );
  }
  // students and parents follow along: their own page, one subject at a time
  if (!isStaff) {
    return (
      <div>
        {!embedded && <PageHeader title="Lessons" />}
        <StudentTopics key={`${student}:${cur?.section_id}:${cur?.subject_id}`} students={kids.map((k) => ({ href: `?${embedded ? "tab=topics&" : ""}child=${k.id}`, label: k.name, active: k.id === student }))} subjects={uniq.map((p) => ({ href: qs(p), label: p.label, active: p === cur }))}
          feed={(feed ?? []) as unknown as FeedRow[]} progress={(prog ?? []) as unknown as ProgressRow[]} pinned={resources} />
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {!embedded && <PageHeader title="Lessons" />}
      {uniq.length === 0 ? <p className="text-[13px] text-ink-500">No subjects allotted to you yet.</p> : <>
        <div className="flex flex-wrap gap-1.5">{uniq.slice(0, 60).map((p) => (
          <Link key={`${p.section_id}:${p.subject_id}`} href={qs(p)} className={`rounded-sm border px-2.5 py-1 text-[13px] ${p === cur ? "border-ink-900 bg-ink-900 text-white" : "border-hair bg-white text-ink-700"}`}>{p.label}</Link>))}</div>
        {cur && <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
          <div className="space-y-4">
            <Resources rows={resources} />
            <Card><CardHeader title="Lessons so far" /><CardBody><Feed rows={(feed ?? []) as unknown as FeedRow[]} canEdit={false} showAttendance={false} pinned={resources.map((r) => r.id)} /></CardBody></Card>
          </div>
          <Card><CardHeader title="Syllabus" /><CardBody><Progress rows={(prog ?? []) as unknown as ProgressRow[]} /></CardBody></Card>
        </div>}
      </>}
    </div>
  );
}
