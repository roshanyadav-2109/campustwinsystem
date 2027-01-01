import { chosenChildCookie } from "@/lib/chosen-child-server";
import { Empty, PageHead } from "@/ui/parts";
import { attachRows, exam } from "@/lib/exam-db";
import { guardTab } from "@/lib/access";
import { getCurrentYear, getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { getStaffScope } from "@/lib/data/scope";
import { isExams } from "@/lib/roles";
import { getMyChildren } from "@/lib/data/analytics";
import { ExamsDesk, type SessionView, type PaperView } from "@/components/exams/exams-desk";
import { ExamRegistrationSettings } from "@/components/exams/exam-registration";
import { ExamShortage } from "@/components/exams/exam-shortage";
import { AbsenceRules, ExamRequests } from "@/components/exams/exam-requests";
import type { Offer, ExamWindow, LateRequest } from "@/app/dashboard/exam-timetable/registration-actions";
import type { MyAbsence, AbsenceRow, AbsenceSettings } from "@/app/dashboard/exam-cell/absence-actions";
import { StudentExams } from "@/components/student/exams";
import { istToday } from "@/lib/clock";

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const PATH = "/dashboard/exam-timetable";

export default async function ExamTimetablePage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab(PATH);
  if (denied) return denied;
  const [session, year, sp] = await Promise.all([getSession(), getCurrentYear(), searchParams]);
  if (!session || !year) return <><PageHead title="Exam timetable" /><p>The new academic year hasn&apos;t started yet</p></>;
  const supabase = await createClient();
  const verifyBase = `https://verify${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org"}/verify/`;

  const { data: sData } = await exam(supabase).from("exam_session" as never)
    .select("id, name, term, assessment_type_id, instructions, withhold_fee_dues, published_at, kind, needs_registration, exam_fee, registration_closes, late_until, late_fine, super_late_until, super_late_fine").eq("academic_year_id", year.id).order("created_at");
  const sessions = (sData ?? []) as unknown as (SessionView & { needs_registration: boolean; exam_fee: number | null; registration_closes: string | null;
    late_until: string | null; late_fine: number | null; super_late_until: string | null; super_late_fine: number | null })[];

  // ---------- families ----------
  if (session.role === "guardian" || session.role === "student") {
    const family = session.role === "guardian" ? await getMyChildren() : [];
    const wanted = Number(one(sp.child)) || (await chosenChildCookie());
    const kidId = session.role === "guardian" ? (family.find((k) => k.id === wanted) ?? family[0])?.id : session.studentId;
    const { data: en } = await supabase.from("student_enrollment").select("student_id, section_id, section:section_id(class_id), student:student_id(full_name, photo_path, gender)")
      .eq("student_id", kidId ?? 0).eq("academic_year_id", year.id).eq("status", "active").limit(1);
    const e = ((en ?? []) as unknown as { student_id: number; section_id: number; section: { class_id: number }; student: { full_name: string } }[])[0];
    const kid = e ? { id: e.student_id, name: e.student.full_name, sectionId: e.section_id, classId: e.section.class_id } : null;
    type Extra = { id: number; session_id: number; subject_id: number; exam_date: string; starts_at: string; ends_at: string; max_marks: number; note: string | null; subject_name: string };
    // the class's papers, then the student's own: supplementary, open exams, late windows (0960), absences on an exam day (0961),
    // and papers of courses taken again (the junior class's paper)
    const mine = (fn: string) => supabase.rpc(fn as never, { p_student: kid?.id ?? 0 } as never);
    const none = Promise.resolve({ data: [] as unknown });
    const [{ data: pData }, { data: supp }, { data: offers }, { data: windows }, { data: absences }, { data: again }] = await Promise.all([
      exam(supabase).from("exam_paper" as never).select("id, session_id, class_id, subject_id, exam_date, starts_at, ends_at, max_marks, note, component, optional_group")
        .in("class_id", [kid?.classId ?? 0]).order("exam_date").order("starts_at"),
      kid ? mine("my_supp_papers") : none, kid ? mine("my_exam_offers") : none, kid ? mine("my_exam_windows") : none, kid ? mine("my_exam_absences") : none, kid ? mine("my_repeat_papers") : none,
    ]);
    await attachRows(supabase, pData ?? [], "subject_id", "subject", "subject", "name");
    const own = (rows: unknown, word = "") => ((rows ?? []) as Extra[]).map((x) => ({ ...x, class_id: null, subject: { name: `${x.subject_name}${word}` } }) as PaperView);
    const papers = [...((pData ?? []) as unknown as PaperView[]), ...own(supp), ...own(again, " (taking again)")].sort((a, b) => `${a.exam_date} ${a.starts_at}`.localeCompare(`${b.exam_date} ${b.starts_at}`));
    return <StudentExams key={kidId ?? 0} higherEd={session.school.higherEd} parent={session.role === "guardian"} family={family.map((k) => ({ id: k.id, name: k.full_name }))} kid={kid} sessions={sessions} papers={papers}
      offers={(offers ?? []) as unknown as Offer[]} windows={(windows ?? []) as unknown as ExamWindow[]} absences={(absences ?? []) as unknown as MyAbsence[]}
      canAsk={session.role === "student" || !session.school.higherEd} school={session.school.name} verifyBase={verifyBase} today={istToday()} />;
  }

  // ---------- staff ----------
  const scope = await getStaffScope();
  const [{ data: types }, { data: subjects }, { data: cs }] = await Promise.all([
    exam(supabase).from("assessment_type").select("id, name, is_numeric").order("name"),
    supabase.from("subject").select("id, name").order("name"),
    supabase.from("class_subject").select("class_id, subject_id").limit(5000),
  ]);
  const sessionId = Number(one(sp.exam)) || sessions.at(-1)?.id || null;
  const { data: pData } = sessionId
    ? await exam(supabase).from("exam_paper" as never).select("id, session_id, class_id, subject_id, exam_date, starts_at, ends_at, max_marks, note, component, optional_group").eq("session_id", sessionId).order("exam_date").order("starts_at")
    : { data: [] };
  await attachRows(supabase, pData ?? [], "subject_id", "subject", "subject", "name");
  // on one day the classes run in their own order: I, II, III
  const level = new Map<number | null, number>([...scope.sections.map((s) => [s.class_id, s.class_level] as const), ...scope.sectionMeta.map((m) => [m.classId, m.classLevel] as const)]);
  const papers = ((pData ?? []) as unknown as PaperView[]).sort((a, b) => `${a.exam_date} ${a.starts_at}`.localeCompare(`${b.exam_date} ${b.starts_at}`) || (level.get(a.class_id) ?? 99) - (level.get(b.class_id) ?? 99));
  const cur = sessions.find((s) => s.id === sessionId) ?? null;
  // attendance shortage rule (colleges): read on its own so the page still loads if the column is not there yet
  const { data: shortRow } = cur && cur.kind === "regular" && session.school.higherEd && isExams(session)
    ? await exam(supabase).from("exam_session" as never).select("shortage_rule").eq("id", cur.id).maybeSingle()
    : { data: null };
  const shortRule = (shortRow as unknown as { shortage_rule?: "withhold" | "allow" | "approve" } | null)?.shortage_rule;
  const printable = scope.isAdmin
    ? scope.sections.map((s) => ({ id: s.id, label: `${s.class_name}-${s.name}`, classId: s.class_id, level: s.class_level }))
    : scope.sectionMeta.filter((m) => m.isClassTeacher).map((m) => ({ id: m.id, label: m.label, classId: m.classId, level: m.classLevel }));
  printable.sort((a, b) => a.level - b.level || a.label.localeCompare(b.label));
  // schools have no exam cell page: very late registrations and exam-day absences are handled here (0960, 0961)
  const schoolDesk = !session.school.higherEd && isExams(session);
  const [{ data: lateQ }, { data: absQ }, { data: absSet }] = schoolDesk
    ? await Promise.all([supabase.rpc("late_exam_requests" as never), supabase.rpc("exam_absence_queue" as never), supabase.rpc("exam_absence_settings" as never)])
    : [{ data: null }, { data: null }, { data: null }];
  const absenceRules = absSet as unknown as AbsenceSettings | null;

  const waiting = ((lateQ ?? []) as unknown as LateRequest[]).filter((r) => r.status === "pending").length + ((absQ ?? []) as unknown as AbsenceRow[]).filter((r) => r.status === "pending").length;
  // the exam department's other work on this exam, each a tab; everybody else sees the papers alone
  const views: { key: string; label: string; needs?: number }[] = [
    { key: "papers", label: "Papers" },
    ...(cur && cur.kind === "regular" && isExams(session) ? [{ key: "registration", label: "Registration" }] : []),
    ...(cur && shortRule ? [{ key: "shortage", label: "Attendance shortage" }] : []),
    ...(schoolDesk ? [{ key: "requests", label: "Requests", needs: waiting }] : []),
  ];
  const view = views.find((v) => v.key === one(sp.tab))?.key ?? "papers";
  const tabs = views.map((v) => ({ href: `${PATH}?${new URLSearchParams({ ...(sessionId ? { exam: String(sessionId) } : {}), ...(v.key === "papers" ? {} : { tab: v.key }) })}`, label: v.label, active: v.key === view, needs: v.needs }));

  return (
    <ExamsDesk key={`${sessionId ?? "none"}-${view}`} canEdit={isExams(session)} sessions={sessions} sessionId={sessionId} papers={papers} tabs={tabs}
      types={(types ?? []).filter((t) => t.is_numeric).map((t) => ({ id: t.id, name: t.name }))}
      classes={scope.classes.map((c) => ({ id: c.id, name: c.name, subjects: (cs ?? []).filter((x) => x.class_id === c.id).map((x) => x.subject_id) }))}
      subjects={(subjects ?? []).map((s) => ({ id: s.id, name: s.name }))}
      sections={printable} school={session.school.name} verifyBase={verifyBase}
      aside={view === "requests" && absenceRules ? <AbsenceRules s={absenceRules} /> : undefined}>
      {view === "registration" && cur ? (
        <ExamRegistrationSettings sessionId={cur.id} on={cur.needs_registration} fee={cur.exam_fee} closes={cur.registration_closes}
          late={{ lateUntil: cur.late_until, lateFine: cur.late_fine, superUntil: cur.super_late_until, superFine: cur.super_late_fine }} />
      ) : view === "shortage" && cur && shortRule ? <ExamShortage key={shortRule} sessionId={cur.id} rule={shortRule} />
        : view === "requests" ? (((lateQ ?? []) as unknown[]).length + ((absQ ?? []) as unknown[]).length > 0
          ? <ExamRequests incidents={[]} late={(lateQ ?? []) as unknown as LateRequest[]} absences={(absQ ?? []) as unknown as AbsenceRow[]} canDecide={false} />
          : <Empty art="no-requests" icon="exams" title="No requests yet" />)
        : null}
    </ExamsDesk>
  );
}
