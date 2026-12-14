import { chosenChildCookie } from "@/lib/chosen-child-server";
import Link from "@/components/ui/hover-link";
import { attachRows, exam } from "@/lib/exam-db";
import { acad } from "@/lib/acad-db";
import { attachInvoices } from "@/lib/data/fee-invoice-link";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { examOutsider, isExams } from "@/lib/roles";
import { istToday } from "@/lib/clock";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { createClient } from "@/lib/supabase/server";
import { getStaffScope } from "@/lib/data/scope";
import { getMyChildren } from "@/lib/data/analytics";
import { ResultsDesk, MyResults, RankList, type PreviewRow, type OpenExam, type RequestView } from "@/components/courses/results";
import { MyBacklogs } from "@/components/courses/supplementary";
import { MyTranscripts, type MyTranscript, type MyTRequest } from "@/components/courses/my-transcripts";
import { loadCards } from "@/lib/data/results";
import { MyPromotion, type MyPromotionRow } from "@/components/promotion/my-promotion";

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// Semester results: CIA + ESE per course, grades, SGPA and CGPA.
export default async function ResultsPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/results");
  if (denied) return denied;
  const [session, sp] = await Promise.all([getSession(), searchParams]);
  if (!session) return null;
  const supabase = await createClient();
  const verifyBase = `https://verify${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org"}/verify/`;
  // signature lines carry the institution's own titles
  const [{ data: mayPublish }, { data: coe }, { data: head }] = await Promise.all([
    supabase.rpc("can_publish_results" as never),
    supabase.rpc("signatory" as never, { p_type: "exams_head" } as never), supabase.rpc("signatory" as never, { p_type: "head" } as never)]);
  const signers = [((coe ?? []) as unknown as { title: string }[])[0]?.title ?? "Controller of Examinations", ((head ?? []) as unknown as { title: string }[])[0]?.title ?? "Principal"];

  if (session.role === "student" || session.role === "guardian") {
    const ids = session.role === "student" ? (session.studentId ? [session.studentId] : []) : await (async () => { const chosen = await chosenChildCookie(); return (await getMyChildren()).sort((a, b) => Number(b.id === chosen) - Number(a.id === chosen)).map((k) => k.id); })();
    const cards = await loadCards(supabase, null, ids, session.school.name);
    const sid = ids[0] ?? 0; // one student at a time (a parent sees the first child; the child switcher covers the rest)
    const [{ data: blData }, { data: openData }, { data: appliedData }, { data: standData }] = sid ? await Promise.all([
      supabase.rpc("student_backlogs" as never, { p_student: sid } as never), supabase.rpc("open_supplementary" as never, { p_student: sid } as never),
      supabase.rpc("my_supp_registrations" as never, { p_student: sid } as never), supabase.rpc("student_standing" as never, { p_student: sid } as never),
    ]) : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }];
    const [{ data: rulesData }, { data: reqData }] = await Promise.all([
      supabase.from("school").select("reval_window_days, reval_fee, retotal_fee, photocopy_fee" as "id").eq("id", session.schoolId).maybeSingle(),
      sid ? exam(supabase).from("reval_request" as never).select("id, result_id, kind, status, old_grade, new_grade, old_ese, new_ese, note, decided_at, invoice_id").eq("student_id", sid) : Promise.resolve({ data: [] }),
    ]);
    const rules = rulesData as unknown as { reval_window_days: number; reval_fee: number | null; retotal_fee: number | null; photocopy_fee: number | null } | null;
    const backlogs = (blData ?? []) as unknown as { course_id: number; semester_id: number; course_code: string; course_name: string; semester_no: number | null; attempts: number; last_grade: string }[];
    const { data: att } = ids.length ? await exam(supabase).from("course_result" as never).select("attempt, grade, passed, course_id").in("student_id", ids).gt("attempt", 1).order("attempt") : { data: [] };
    await attachRows(acad(supabase), att ?? [], "course_id", "course", "course", "code, name");
    const attempts = ((att ?? []) as unknown as { attempt: number; grade: string; passed: boolean; course: { code: string; name: string } }[]).map((a) => ({ code: a.course.code, name: a.course.name, attempt: a.attempt, grade: a.grade, passed: a.passed }));
    const [{ data: trIssued }, { data: trReq }, { data: trFee }] = sid ? await Promise.all([
      exam(supabase).from("transcript_issue" as never).select("id, serial, issued_at, revoked_at").eq("student_id", sid).order("issued_at", { ascending: false }),
      exam(supabase).from("transcript_request" as never).select("id, copies, status, created_at").eq("student_id", sid).order("created_at", { ascending: false }),
      supabase.from("school").select("transcript_fee" as "id").eq("id", session.schoolId).maybeSingle()]) : [{ data: [] }, { data: [] }, { data: null }];
    const held = (await Promise.all(ids.map(async (id) => ((await supabase.rpc("my_result_holds" as never, { p_student: id } as never)).data ?? []) as unknown as { semester_no: number | null; reason: string }[]))).flat();
    // promotion outcome (0941) and who runs the exams (0942): where the university does, it prints the grade cards and transcripts
    const [{ data: promo }, { data: modeInfo }, { data: enr }] = sid ? await Promise.all([
      supabase.rpc("my_promotion_outcome" as never, { p_student: sid } as never), supabase.rpc("exam_mode_info" as never),
      supabase.from("student_enrollment").select("status, section:section_id(class:class_id(programme_id))" as "status").eq("student_id", sid).order("academic_year_id", { ascending: false }).limit(1),
    ]) : [{ data: [] }, { data: null }, { data: [] }];
    const mode = modeInfo as unknown as { mode: string; university_programmes: number[] } | null;
    const myProg = ((enr ?? []) as unknown as { section: { class: { programme_id: number | null } | null } | null }[])[0]?.section?.class?.programme_id ?? null;
    const byUniversity = !!mode && (mode.mode === "university" || (mode.mode === "mixed" && myProg != null && mode.university_programmes.includes(myProg)));
    return (
      <div className="space-y-4">
        <PageHeader title="Results" description="SGPA, CGPA and grade cards." />
        {((promo ?? []) as unknown as MyPromotionRow[])[0] ? <MyPromotion row={((promo ?? []) as unknown as MyPromotionRow[])[0]} /> : null}
        {byUniversity && <p className="text-[13px] text-ink-700">Your university prints the grade cards and transcripts. The marks here are for your information.</p>}
        {held.map((h, i) => <p key={i} role="status" className="rounded-sm border border-down bg-white px-3 py-2 text-[13px] text-down">Semester {h.semester_no ?? ""} result is held back: {h.reason}. Speak to the office.</p>)}
        <MyBacklogs studentId={sid} backlogs={backlogs} attempts={attempts} open={(openData ?? []) as unknown as { session_id: number; session_name: string; for_semester_id: number; fee_per_course: number | null; registration_closes: string | null }[]}
          applied={(appliedData ?? []) as unknown as { id: number; session_id: number; session_name: string; course_id: number; course_code: string; status: string; fee_due: number | null }[]}
          standing={((standData ?? []) as unknown as { cgpa: number | null; credits_earned: number; backlogs: number }[])[0] ?? null} />
        {cards.length === 0 ? (held.length ? null : <EmptyState art="no-marks" title="No results published yet" hint="Results show here once published. You'll be notified." />) : <MyResults cards={cards} verifyBase={verifyBase} signers={signers} gradeCard={!byUniversity}
          studentId={sid} open={(openData ?? []) as unknown as OpenExam[]} windowDays={rules?.reval_window_days ?? 15} revalFee={rules?.reval_fee ?? null} retotalFee={rules?.retotal_fee ?? null} photocopyFee={rules?.photocopy_fee ?? null}
          requested={(await attachInvoices<RequestView & { invoice_id: number | null }, { status: string }>(supabase, (reqData ?? []) as unknown as (RequestView & { invoice_id: number | null })[], "status")).map((r) => ({ ...r, fee_pending: !!r.invoice && (r.invoice.status === "due" || r.invoice.status === "part") }))} />}
        {/* transcripts come after the results, and only once there is something to put on one (or one was already asked for) */}
        {sid && !byUniversity && (cards.length > 0 || (trIssued ?? []).length > 0 || (trReq ?? []).length > 0) ? <MyTranscripts studentId={sid} issued={(trIssued ?? []) as unknown as MyTranscript[]} requests={(trReq ?? []) as unknown as MyTRequest[]} fee={(trFee as unknown as { transcript_fee: number | null } | null)?.transcript_fee ?? null} signers={signers} verifyBase={verifyBase} /> : null}
      </div>
    );
  }

  const { data: semData } = await supabase.from("semester" as never).select("id, kind, starts_on, ends_on, is_current").in("kind", ["odd", "even"]).order("starts_on", { ascending: false }).limit(12);
  const sems = (semData ?? []) as unknown as { id: number; kind: string; starts_on: string; ends_on: string; is_current: boolean }[];
  if (!sems.length) return (<div><PageHeader title="Results" /><EmptyState art="nothing-yet" title="No semesters yet" hint="Ask the office to set up semesters." /></div>);
  // opens on the current semester (else the latest one that has started), not on a future one with nobody in it yet
  const todayIST = istToday();
  const semId = Number(one(sp.semester)) || (sems.find((s) => s.is_current) ?? sems.find((s) => s.starts_on <= todayIST) ?? sems[0]).id;
  const scope = await getStaffScope();
  const own = scope.isAdmin ? scope.sections.map((s) => ({ id: s.id, label: `${s.class_name}-${s.name}` })) : scope.sectionMeta.filter((m) => m.isClassTeacher).map((m) => ({ id: m.id, label: m.label }));
  // Heads of Department, Deans and coordinators: their department's sections too
  const { data: scoped } = scope.isAdmin ? { data: [] } : await supabase.rpc("my_scope_sections" as never);
  const sections = [...own, ...((scoped ?? []) as unknown as { id: number; label: string }[]).filter((x) => !own.some((o) => o.id === x.id))];
  if (!sections.length) return (<div><PageHeader title="Results" /><EmptyState art="no-sections" title="No sections to show" hint="Shows your sections as in-charge, or your department's if you head it." /></div>);
  const sectionId = Number(one(sp.section)) || sections[0].id;
  const section = sections.find((s) => s.id === sectionId) ?? sections[0];
  // colleges and universities (1004): the head, the office, Deans and HoDs see published results only, never the exam cell's
  // working preview of unpublished marks
  const viewOnly = examOutsider(session);
  const [{ data: prev, error }, { data: byUni }] = await Promise.all([
    viewOnly ? publishedRows(supabase, semId, section.id) : supabase.rpc("compute_course_results" as never, { p_semester: semId, p_section: section.id } as never),
    supabase.rpc("section_exams_by_university" as never, { p_section: section.id } as never)]);
  const universityRuns = byUni === true;
  const ids = [...new Set(((prev ?? []) as unknown as PreviewRow[]).map((r) => r.student_id))];
  const { data: pub } = ids.length
    ? await exam(supabase).from("semester_result" as never).select("student_id, sgpa, cgpa, withheld_reason").eq("semester_id", semId).in("student_id", ids)
    : { data: [] };
  const published = new Map(((pub ?? []) as unknown as { student_id: number; sgpa: number | null; cgpa: number | null; withheld_reason: string | null }[]).map((p) => [p.student_id, p]));
  const link = (q: Record<string, number>) => `?${new URLSearchParams({ semester: String(semId), section: String(section.id), ...Object.fromEntries(Object.entries(q).map(([k, v]) => [k, String(v)])) })}`;
  return (
    <div className="space-y-4">
      <PageHeader title="Results" description={viewOnly ? "Published results: grades, SGPA and CGPA. The exam cell computes and publishes them." : "CIA and ESE marks, grades, SGPA and CGPA. Publishing freezes them."} />
      <div className="flex flex-wrap gap-1.5">{sems.map((s) => (
        <Link key={s.id} href={link({ semester: s.id })} className={`rounded-sm border px-2.5 py-1 text-[13px] ${s.id === semId ? "border-[#2a5ee0] bg-[#f4f5f5] text-[#2a5ee0]" : "border-hair bg-white text-ink-700"}`}>
          {s.kind === "odd" ? "Odd" : "Even"} semester {s.starts_on.slice(0, 4)}{s.is_current ? " (current)" : ""}</Link>))}
      </div>
      <div className="flex flex-wrap gap-1.5">{sections.map((s) => (
        <Link key={s.id} href={link({ section: s.id })} className={`rounded-sm border px-2.5 py-1 text-[13px] ${s.id === section.id ? "border-ink-900 bg-ink-900 text-white" : "border-hair bg-white text-ink-700"}`}>{s.label}</Link>))}
      </div>
      {error ? <EmptyState art="error" title="Could not prepare results" hint={error.message} /> : (
        <>
        {universityRuns && (
          <p className="text-[13px] text-ink-700">The university runs this programme&apos;s exams: its results come in through <Link href="/dashboard/university" className="font-medium text-[#2a5ee0] hover:underline">University</Link>. Internal marks are shown here; nothing is published from this page.</p>
        )}
        {!universityRuns && mayPublish !== true && !viewOnly && (session.staffRole === "office" || isExams(session)) && (
          <p className="text-[13px] text-ink-700">{(() => { const c = ((coe ?? []) as unknown as { title: string }[])[0];
            return c ? `The ${c.title} publishes results.` : "The office or the head publishes results."; })()}</p>
        )}
        <ResultsDesk key={`${semId}-${section.id}`} semesterId={semId} sectionId={section.id} rows={(prev ?? []) as unknown as PreviewRow[]}
          published={Object.fromEntries(published)} canPublish={mayPublish === true && !universityRuns && !viewOnly} verifyBase={verifyBase} signers={signers} />
          <RankList semesterId={semId} />
        </>
      )}
    </div>
  );
}

// The published course results of a section's students in a semester, in the shape of the exam cell's preview rows
// (the database shows these people published rows only: exam.course_result, 1004).
async function publishedRows(supabase: Awaited<ReturnType<typeof createClient>>, semId: number, sectionId: number): Promise<{ data: PreviewRow[]; error: { message: string } | null }> {
  const { data: enr } = await supabase.from("student_enrollment").select("student_id, roll_no, student:student_id(full_name)").eq("section_id", sectionId).eq("status", "active");
  const people = (enr ?? []) as unknown as { student_id: number; roll_no: number | null; student: { full_name: string } | null }[];
  if (!people.length) return { data: [], error: null };
  const { data, error } = await exam(supabase).from("course_result" as never)
    .select("student_id, course_id, credits, cia, cia_max, ese, ese_max, percent, grade, point, passed")
    .eq("semester_id", semId).in("student_id", people.map((p) => p.student_id)).not("published_at", "is", null);
  const rows = (data ?? []) as unknown as (Omit<PreviewRow, "student_name" | "roll_no" | "course_code" | "course_name" | "status"> & { course: { code: string; name: string } | null })[];
  await attachRows(acad(supabase), rows, "course_id", "course", "course", "code, name");
  const who = new Map(people.map((p) => [p.student_id, p]));
  return {
    error: error ? { message: error.message } : null,
    data: rows.map((r) => ({ ...r, student_name: who.get(r.student_id)?.student?.full_name ?? "", roll_no: who.get(r.student_id)?.roll_no ?? null,
      course_code: r.course?.code ?? "", course_name: r.course?.name ?? "", status: r.passed ? "pass" : "fail" })),
  };
}
