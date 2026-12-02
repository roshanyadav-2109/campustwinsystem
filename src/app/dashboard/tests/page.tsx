import Link from "@/components/ui/hover-link";
import { exam } from "@/lib/exam-db";
import { guardTab } from "@/lib/access";
import { getSession, getCurrentYear } from "@/lib/session";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { TestBuilder, TakeTest, Review, TestSummary, ResultsCsv, TestMonitor, type Pair } from "@/components/tests/tests";
import { SendToCampuses, UniversitySummary, CampusCopySettings, InvigilatorPicker } from "@/components/tests/university-tests";
import type { CampusRow, UniSummaryRow } from "@/app/dashboard/tests/university-actions";
import { isExamsDept } from "@/lib/roles";
import { ProctorPanel, ResultsActions } from "@/components/proctor/panel";
import { BankManager } from "@/components/tests/bank";
import type { Rules } from "@/app/dashboard/tests/proctor-actions";
import { when } from "@/lib/when";

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// Online tests and quizzes: teachers set them; students take them in the set time; marks follow.
export default async function TestsPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/tests");
  if (denied) return denied;
  const [session, year, sp] = await Promise.all([getSession(), getCurrentYear(), searchParams]);
  if (!session || !year) return null;
  const supabase = await createClient();

  // ---------- students ----------
  if (session.role === "student") {
    const take = Number(one(sp.take)) || 0, review = Number(one(sp.review)) || 0;
    if (review) return <div className="mx-auto max-w-3xl space-y-3"><PageHeader title="Your answers" /><Link href="/dashboard/tests" className="text-[13px] text-[#0F6CBD] hover:underline">Back to tests</Link><Review attemptId={review} canMark={false} /></div>;
    const [{ data, error: testsError }, { data: rulesData }] = await Promise.all([supabase.rpc("my_tests" as never), supabase.rpc("my_test_rules" as never)]);
    const rules = (rulesData ?? {}) as unknown as Record<string, Rules>;
    const rows = (data ?? []) as unknown as { id: number; title: string; subject: string; opens_at: string; closes_at: string; minutes: number; attempts: number; used: number; open_attempt: number | null; best: number | null; total: number; to_mark: number; can_review: boolean; has_code: boolean; pass_marks: number | null; questions: number; kind: string; location_mode: string }[];
    if (take) { const r = rows.find((x) => x.id === take); return <div className="mx-auto max-w-3xl space-y-3"><PageHeader title="Test" /><TakeTest testId={take} needsCode={!!r?.has_code && !r.open_attempt} location={(r?.location_mode ?? "off") as "off" | "record" | "inside"} rules={rules[String(take)] ?? null} resume={!!r?.open_attempt} /></div>; }
    const now = Date.now();
    const [{ data: lastAtt }, { data: retakeData }] = rows.length ? await Promise.all([supabase.rpc("my_test_attempts" as never),
      // a retake the invigilator allowed (0634): start_test lets this student start once more, even after the test closed
      exam(supabase).from("test_retake" as never).select("test_id, used_at, attempt_id").gt("until" as never, new Date().toISOString() as never)]) : [{ data: [] }, { data: [] }];
    const retakeRows = (retakeData ?? []) as unknown as { test_id: number; used_at: string | null; attempt_id: number | null }[];
    const retakes = new Set(retakeRows.filter((x) => !x.used_at).map((x) => x.test_id));
    const retakeAttempts = new Set(retakeRows.map((x) => x.attempt_id).filter((x): x is number => x != null));
    const lastOf = new Map(((lastAtt ?? []) as unknown as { test_id: number; attempt_id: number }[]).map((x) => [x.test_id, x.attempt_id]));
    return (
      <div className="space-y-4">
        <PageHeader title="Tests" description={`Tests and quizzes from your ${session.school.higherEd ? "faculty" : "teachers"}. The time starts when you open a test; answers are saved as you choose them.`} />
        <Card><CardBody className="p-0">{rows.length === 0 ? <p className="px-4 py-3 text-[13px] text-ink-500">{testsError ? "Your tests could not be loaded just now. Refresh the page to try again." : "No tests yet."}</p> : (
          <table className="w-full text-[13px]"><tbody>{rows.map((t) => {
            const open = now >= new Date(t.opens_at).getTime() && now <= new Date(t.closes_at).getTime();
            const retake = retakes.has(t.id) && !t.open_attempt;
            const canStart = (open && (t.open_attempt || t.used < t.attempts)) || retake || (!!t.open_attempt && retakeAttempts.has(t.open_attempt));
            return (
              <tr key={t.id} className="border-t border-hair first:border-t-0">
                <td className="px-4 py-2"><b>{t.title}</b>{t.kind === "survey" && <span className="ml-1.5 text-[12px] text-ink-500">survey</span>}<span className="block text-[12px] text-ink-500">{t.subject} · {t.questions} question{t.questions === 1 ? "" : "s"} · {t.minutes} min · {when(t.opens_at)} to {when(t.closes_at)}{t.has_code ? " · access code needed" : ""}{t.location_mode === "inside" ? " · must be taken inside the exam area (location needed)" : t.location_mode === "record" ? " · asks for your location" : ""}{rules[String(t.id)]?.proctor ? ` · proctored${rules[String(t.id)].fullscreen ? " in full screen" : ""} (no camera)` : ""}{rules[String(t.id)]?.ip_rules ? " · allowed network only" : ""}{rules[String(t.id)]?.late_minutes != null ? ` · entry closes ${rules[String(t.id)].late_minutes} min after opening` : ""}</span></td>
                <td className="px-2 py-2 tabular">{t.best == null && t.used > 0 && !t.open_attempt && rules[String(t.id)]?.held ? <span className="text-ink-500">results not released yet</span> : t.best != null ? `${Number(t.best)} / ${Number(t.total)}${t.to_mark ? " (marking)" : t.pass_marks != null ? (Number(t.best) >= Number(t.pass_marks) ? " · passed" : " · not passed") : ""}` : ""}</td>
                <td className="px-4 py-2 text-right">{canStart ? <Link href={`?take=${t.id}`} className="font-medium text-[#0F6CBD] hover:underline">{t.open_attempt ? "Continue" : retake ? "Retake" : "Start"}</Link>
                  : now < new Date(t.opens_at).getTime() ? <span className="text-ink-500">opens {when(t.opens_at)}</span>
                  : lastOf.get(t.id) ? <Link href={`?review=${lastOf.get(t.id)}`} className="text-[#0F6CBD] hover:underline">{t.can_review ? "See answers" : "See score"}</Link> : <span className="text-ink-500">closed</span>}</td>
              </tr>); })}</tbody></table>)}
        </CardBody></Card>
      </div>
    );
  }

  // ---------- teachers ----------
  const q = supabase.from("teacher_allotment").select("section_id, subject_id, section:section_id(name, class:class_id(name)), subject:subject_id(name)").eq("academic_year_id", year.id).not("subject_id", "is", null);
  const { data: al } = session.seesAll ? await q.limit(2000) : await q.eq("staff_id", session.staffId ?? 0);
  const pairs: Pair[] = [...new Map(((al ?? []) as unknown as { section_id: number; subject_id: number; section: { name: string; class: { name: string } | null } | null; subject: { name: string } | null }[])
    .map((r) => [`${r.section_id}:${r.subject_id}`, { section_id: r.section_id, subject_id: r.subject_id, label: `${r.section?.class?.name ?? ""}-${r.section?.name ?? ""}`, subject: r.subject?.name ?? "" }])).values()];
  const edit = Number(one(sp.edit)) || 0, results = Number(one(sp.results)) || 0, attempt = Number(one(sp.attempt)) || 0;
  const [{ data: mine }, { data: uniData }, { data: originData }, { data: flagData }] = await Promise.all([
    supabase.rpc("my_set_tests" as never), supabase.rpc("university_tests" as never), supabase.rpc("campus_test_origins" as never), supabase.rpc("test_flags" as never)]);
  const flags = (flagData ?? {}) as unknown as Record<string, { proctor: boolean; exam: boolean; results_mode: string; released: boolean; marks_sent: boolean; runs: boolean; act: boolean }>;
  // university-wide tests: those this person sends to campuses, and this campus's copies of them
  const uniIds = new Set(((uniData ?? []) as unknown as { id: number }[]).map((x) => x.id));
  const origins = new Map(((originData ?? []) as unknown as { test_id: number; university: string | null; from_campus: string; opens_at: string; closes_at: string; location_mode: string;
    my_opens: string; my_closes: string; my_location: string; my_zones: number[]; published: boolean }[]).map((x) => [x.test_id, x]));
  const runsCampus = isExamsDept(session) || session.isAdminScope;
  const tests = (mine ?? []) as unknown as { id: number; title: string; subject: string; sections: string; opens_at: string; closes_at: string; published: boolean; attempts: number; to_mark: number; my_role: string; location_mode: string; kind: string; anonymous: boolean }[];
  const back = <Link href="/dashboard/tests" className="text-[13px] text-[#0F6CBD] hover:underline">Back to tests</Link>;
  const send = Number(one(sp.send)) || 0, uni = Number(one(sp.uni)) || 0, campusCopy = Number(one(sp.campus)) || 0, invigilate = Number(one(sp.invigilate)) || 0;
  if (send || uni) {
    const id = send || uni;
    const t = tests.find((x) => x.id === id);
    if (!t || !uniIds.has(id)) return (<div className="space-y-3"><PageHeader title="Test" />{back}<p className="text-[13px] text-ink-700">Only the university sends this test to campuses.</p></div>);
    const [{ data: cs }, { data: sm }] = await Promise.all([supabase.rpc("test_campuses" as never, { p_test: id } as never), supabase.rpc("university_test_summary" as never, { p_test: id } as never)]);
    return (<div className="space-y-3"><PageHeader title={t.title} description={`${t.subject} · ${when(t.opens_at)} to ${when(t.closes_at)}`} />{back}
      <div className="flex gap-1.5">{[["send", "Send to campuses"], ["uni", "All campuses"]].map(([k, l]) => (
        <Link key={k} href={`?${k}=${id}`} className={`rounded-sm border px-2.5 py-1 text-[13px] ${(k === "send" ? send : uni) ? "border-ink-900 bg-ink-900 text-white" : "border-hair bg-white text-ink-700"}`}>{l}</Link>))}</div>
      {send ? <SendToCampuses testId={id} campuses={(cs ?? []) as unknown as CampusRow[]} /> : <UniversitySummary title={t.title} rows={(sm ?? []) as unknown as UniSummaryRow[]} />}</div>);
  }
  if (campusCopy) {
    const t = tests.find((x) => x.id === campusCopy), o = origins.get(campusCopy);
    if (!t || !o || !runsCampus) return (<div className="space-y-3"><PageHeader title="Test" />{back}<p className="text-[13px] text-ink-700">The campus&apos;s examinations department sets this test.</p></div>);
    const { data: z } = await supabase.rpc("list_geo_zones" as never);
    return (<div className="space-y-3"><PageHeader title={t.title} description={`${t.subject} · ${t.sections}`} />{back}
      <CampusCopySettings testId={t.id} from={o.university ?? o.from_campus} opens={o.my_opens} closes={o.my_closes} uniOpens={o.opens_at} uniCloses={o.closes_at} location={o.my_location} uniLocation={o.location_mode}
        zoneIds={o.my_zones ?? []} zones={((z ?? []) as unknown as { id: number; name: string; radius_m: number; active?: boolean }[]).filter((x) => x.active !== false)} published={o.published} /></div>);
  }
  if (invigilate) {
    const t = tests.find((x) => x.id === invigilate);
    if (!t || !(runsCampus || t.my_role === "setter")) return (<div className="space-y-3"><PageHeader title="Test" />{back}<p className="text-[13px] text-ink-700">The examinations department or the test&apos;s teacher picks invigilators.</p></div>);
    const [{ data: ids }, { data: st }] = await Promise.all([supabase.rpc("test_invigilator_ids" as never, { p_test: t.id } as never), supabase.from("staff").select("id, full_name").order("full_name").limit(1000)]);
    return (<div className="space-y-3"><PageHeader title={t.title} description={`${t.subject} · ${t.sections} · ${when(t.opens_at)} to ${when(t.closes_at)}`} />{back}
      <InvigilatorPicker testId={t.id} initial={((ids ?? []) as unknown as number[]).map(Number)} staff={((st ?? []) as { id: number; full_name: string }[]).map((x) => ({ id: x.id, name: x.full_name }))} /></div>);
  }
  if (one(sp.bank)) {
    const subs = [...new Map(pairs.map((p) => [p.subject_id, p.subject])).entries()].map(([id, name]) => ({ id, name }));
    return (<div className="space-y-3"><PageHeader title="Question bank" description="Each subject's questions, kept by its teachers and reused in tests. Pick them in a test with From the question bank; put a test's pools to pick N per student." />{back}
      <BankManager subjects={subs} /></div>);
  }
  const watch = Number(one(sp.monitor)) || 0;
  if (watch) {
    const t = tests.find((x) => x.id === watch);
    if (!t) return (<div className="space-y-3"><PageHeader title="Test" /><p className="text-[13px] text-ink-700">This test is not one you can watch.</p></div>);
    const live = t.my_role !== "exams";
    const proctored = !!flags[String(t.id)]?.proctor || !!flags[String(t.id)]?.exam;
    const view = one(sp.view) === "students" || !proctored ? "students" : "proctor";
    return (<div className="space-y-3"><PageHeader title={t.title} description={`${t.subject} · ${t.sections} · ${when(t.opens_at)} to ${when(t.closes_at)}`} />
      <Link href="/dashboard/tests" className="text-[13px] text-[#0F6CBD] hover:underline">Back to tests</Link>
      {proctored && <div className="flex gap-1.5">{[["proctor", "Proctoring"], ["students", "Students and location"]].map(([k, l]) => (
        <Link key={k} href={`?monitor=${t.id}&view=${k}`} className={`rounded-sm border px-2.5 py-1 text-[13px] ${view === k ? "border-ink-900 bg-ink-900 text-white" : "border-hair bg-white text-ink-700"}`}>{l}</Link>))}</div>}
      {view === "proctor" ? <ProctorPanel testId={t.id} /> : <TestMonitor testId={t.id} title={t.title} live={live} locationMode={t.location_mode} survey={t.kind === "survey"} />}</div>);
  }
  if (one(sp.new) || edit) {
    const [{ data: t }, { data: z }, { data: st }] = await Promise.all([
      edit ? supabase.rpc("test_for_teacher" as never, { p_id: edit } as never) : Promise.resolve({ data: null }),
      supabase.rpc("list_geo_zones" as never),
      supabase.from("staff").select("id, full_name").order("full_name").limit(1000),
    ]);
    const survey = one(sp.new) === "survey" || (t as unknown as { kind?: string } | null)?.kind === "survey";
    return (<div className="space-y-3"><PageHeader title={edit ? (survey ? "Edit survey" : "Edit test") : survey ? "New survey" : "New test"} /><Link href="/dashboard/tests" className="text-[13px] text-[#0F6CBD] hover:underline">Back to tests</Link>
      <TestBuilder key={edit || one(sp.new) || "new"} pairs={pairs} survey={survey} initial={(t ?? null) as never}
        zones={((z ?? []) as unknown as { id: number; name: string; radius_m: number }[])} staff={((st ?? []) as { id: number; full_name: string }[]).map((x) => ({ id: x.id, name: x.full_name }))} /></div>);
  }
  if (attempt) return (<div className="mx-auto max-w-3xl space-y-3"><PageHeader title="Answers" /><Link href={`?results=${results}`} className="text-[13px] text-[#0F6CBD] hover:underline">Back to results</Link><Review attemptId={attempt} canMark /></div>);
  if (results) {
    const { data } = await supabase.rpc("test_results" as never, { p_test: results } as never);
    const rows = (data ?? []) as unknown as { attempt_id: number; student_name: string; section: string | null; attempt_no: number; submitted_at: string | null; score: number | null; to_mark: number; total: number; leaves: number; pass_marks: number | null }[];
    const { data: meta } = await supabase.rpc("test_for_teacher" as never, { p_id: results } as never);
    const title = (meta as unknown as { title?: string } | null)?.title ?? "Results";
    const isSurvey = (meta as unknown as { kind?: string } | null)?.kind === "survey";
    const tab = one(sp.tab) === "summary" ? "summary" : "responses";
    const tabs = (
      <div className="flex flex-wrap items-center gap-1.5">{[["responses", `Responses (${rows.length})`], ["summary", "Summary"]].map(([k, l]) => (
        <Link key={k} href={`?results=${results}&tab=${k}`} className={`rounded-sm border px-2.5 py-1 text-[13px] ${tab === k ? "border-ink-900 bg-ink-900 text-white" : "border-hair bg-white text-ink-700"}`}>{l}</Link>))}
        <span className="ml-auto"><ResultsCsv title={title} rows={rows} /></span></div>);
    const fl = flags[String(results)];
    let actions: React.ReactNode = null;
    if (fl?.runs && !isSurvey) {
      const { data: ty } = fl.exam ? { data: [] } : await exam(supabase).from("assessment_type").select("id, name").order("id");
      actions = <ResultsActions testId={results} exam={fl.exam} released={fl.released} manual={fl.results_mode === "manual"} marksSent={fl.marks_sent} types={((ty ?? []) as { id: number; name: string }[])} />;
    }
    if (tab === "summary") return (<div className="space-y-3"><PageHeader title={title} /><Link href="/dashboard/tests" className="text-[13px] text-[#0F6CBD] hover:underline">Back to tests</Link>{tabs}{actions}<TestSummary testId={results} survey={isSurvey} /></div>);
    return (
      <div className="space-y-3"><PageHeader title={title} /><Link href="/dashboard/tests" className="text-[13px] text-[#0F6CBD] hover:underline">Back to tests</Link>{tabs}{actions}
        <Card><CardBody className="p-0">{rows.length === 0 ? <p className="px-4 py-3 text-[13px] text-ink-500">Nobody has taken it yet.</p> : (
          <table className="w-full text-[13px]"><tbody>{rows.map((r) => (
            <tr key={r.attempt_id} className="border-t border-hair first:border-t-0">
              <td className="px-4 py-1.5 font-medium">{r.student_name}</td><td className="px-2 py-1.5 text-ink-500">{r.section}{r.attempt_no > 1 ? ` · attempt ${r.attempt_no}` : ""}</td>
              <td className="px-2 py-1.5 tabular">{r.submitted_at ? `${Number(r.score ?? 0)} / ${Number(r.total)}` : "in progress"}{r.submitted_at && !r.to_mark && r.pass_marks != null ? <span className={Number(r.score) >= Number(r.pass_marks) ? " text-up" : " text-down"}> · {Number(r.score) >= Number(r.pass_marks) ? "pass" : "not passed"}</span> : null}</td>
              <td className="px-2 py-1.5 text-[12px] text-[#7A4A00]">{r.leaves ? `left the page ${r.leaves}×` : ""}</td>
              <td className="px-4 py-1.5 text-right">{r.student_name.startsWith("Response ") && !r.section ? null : r.to_mark ? <Link href={`?results=${results}&attempt=${r.attempt_id}`} className="font-medium text-[#0F6CBD] hover:underline">Mark {r.to_mark} written</Link>
                : r.submitted_at ? <Link href={`?results=${results}&attempt=${r.attempt_id}`} className="text-[#0F6CBD] hover:underline">Answers</Link> : null}</td>
            </tr>))}</tbody></table>)}</CardBody></Card></div>);
  }
  return (
    <div className="space-y-4">
      <PageHeader title="Tests" description="Online tests and quizzes for your sections, built like a form: choices, checkboxes, dropdowns, short answers, numbers and paragraphs, with a timer, sections and pictures. Answers are marked at once; you mark the paragraphs." />
      {pairs.length > 0 && <div className="flex gap-2"><Link href="?new=1" className="inline-block rounded-sm bg-ink-900 px-3 py-1.5 text-[13px] font-medium text-white">New test or quiz</Link>
        <Link href="?new=survey" className="inline-block rounded-sm border border-hair bg-white px-3 py-1.5 text-[13px] font-medium text-ink-900">New survey</Link>
        <Link href="?bank=1" className="inline-block rounded-sm border border-hair bg-white px-3 py-1.5 text-[13px] font-medium text-ink-900">Question bank</Link></div>}
      {isExamsDept(session) && <p className="text-[13px]"><Link href="/dashboard/exam-cell/online" className="text-[#0F6CBD] hover:underline">Online exams from the exam timetable</Link></p>}
      {isExamsDept(session) && <p className="text-[13px] text-ink-700">As the examinations department you see every test here, with each student&apos;s time, page leaves, location and device under Summary.</p>}
      <Card><CardHeader title="Your tests" /><CardBody className="p-0">{tests.length === 0 ? <p className="px-4 py-3 text-[13px] text-ink-500">No tests yet.</p> : (
        <table className="w-full text-[13px]"><tbody>{tests.map((t) => (
          <tr key={t.id} className="border-t border-hair first:border-t-0">
            <td className="px-4 py-2"><b>{t.title}</b>{t.kind === "survey" && <span className="ml-1.5 text-[12px] text-ink-500">survey{t.anonymous ? ", anonymous" : ""}</span>}{t.my_role === "invigilator" && <span className="ml-1.5 text-[12px] text-[#0F6CBD]">you invigilate</span>}{origins.get(t.id) && <span className="ml-1.5 text-[12px] text-[#0F6CBD]">from {origins.get(t.id)!.university ?? origins.get(t.id)!.from_campus}</span>}{uniIds.has(t.id) && <span className="ml-1.5 text-[12px] text-ink-500">university test</span>}{flags[String(t.id)]?.exam && <span className="ml-1.5 text-[12px] text-ink-500">online exam</span>}{flags[String(t.id)]?.proctor && <span className="ml-1.5 text-[12px] text-ink-500">proctored</span>}{flags[String(t.id)]?.results_mode === "manual" && !flags[String(t.id)]?.released && <span className="ml-1.5 text-[12px] text-ink-500">results held</span>}<span className="block text-[12px] text-ink-500">{t.subject} · {t.sections} · {when(t.opens_at)} to {when(t.closes_at)}</span></td>
            <td className="px-2 py-2">{t.published ? <span className="text-up">published</span> : <span className="text-ink-500">draft</span>}</td>
            <td className="px-2 py-2 tabular">{t.attempts} submitted{t.to_mark ? `, ${t.to_mark} to mark` : ""}</td>
            <td className="px-4 py-2 text-right">{t.my_role === "setter" && <>{!origins.has(t.id) && <><Link href={`?edit=${t.id}`} className="text-[#0F6CBD] hover:underline">Edit</Link> · </>}<Link href={`?results=${t.id}`} className="text-[#0F6CBD] hover:underline">Results</Link> · </>}
              {uniIds.has(t.id) && <><Link href={`?send=${t.id}`} className="text-[#0F6CBD] hover:underline">Send to campuses</Link> · <Link href={`?uni=${t.id}`} className="text-[#0F6CBD] hover:underline">All campuses</Link> · </>}
              {origins.has(t.id) && runsCampus && <><Link href={`?campus=${t.id}`} className="text-[#0F6CBD] hover:underline">Set for this campus</Link> · </>}
              {(runsCampus || t.my_role === "setter") && <><Link href={`?invigilate=${t.id}`} className="text-[#0F6CBD] hover:underline">Invigilators</Link> · </>}
              <Link href={`?monitor=${t.id}`} className="text-[#0F6CBD] hover:underline">{t.my_role === "exams" ? "Summary" : "Watch"}</Link></td>
          </tr>))}</tbody></table>)}</CardBody></Card>
    </div>
  );
}
