import { exam } from "@/lib/exam-db";
import { guardTab } from "@/lib/access";
import { getSession, getCurrentYear } from "@/lib/session";
import { FactBlocks, Facts, Records, type RecordRow } from "@/components/student/record-list";
import { Figures } from "@/components/lead/figures";
import { Btn, PageHead, Tabs } from "@/ui/parts";
import { createClient } from "@/lib/supabase/server";
import { ExamScreen } from "@/components/tests/exam-screen";
import { TakeTest } from "@/components/tests/tests";
import { TestBuilder, type Pair } from "@/components/tests/builder";
import { Answers, PracticeResults, type PracticeRow, Responses, ResultsCsv, TestMonitor, TestSummary, type ResultRow } from "@/components/tests/staff";
import { SendToCampuses, UniversitySummary, CampusCopySettings, InvigilatorPicker } from "@/components/tests/university-tests";
import type { CampusRow, UniSummaryRow } from "@/app/dashboard/tests/university-actions";
import { StudentReview, StudentTests, type StudentTest } from "@/components/student/tests";
import { isExamsDept } from "@/lib/roles";
import { ProctorPanel, ResultsActions } from "@/components/proctor/panel";
import { BankManager } from "@/components/tests/bank";
import { LiveHost, LiveJoin, LiveQuizzes } from "@/components/tests/live-quiz";
import type { HostView, LiveView, QuizRow } from "@/components/tests/live-types";
import type { Rules } from "@/app/dashboard/tests/proctor-actions";
import { when } from "@/lib/when";
import { nowMs } from "@/lib/clock";

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// Online tests and quizzes: teachers set them; students take them in the set time; marks follow.
export default async function TestsPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/tests");
  if (denied) return denied;
  const [session, year, sp] = await Promise.all([getSession(), getCurrentYear(), searchParams]);
  if (!session) return null;
  if (!year) return <><PageHead title="Tests" /><p>The new academic year hasn&apos;t started yet</p></>;
  const supabase = await createClient();

  // ---------- students ----------
  if (session.role === "student") {
    const take = Number(one(sp.take)) || 0, review = Number(one(sp.review)) || 0;
    if (review) return <StudentReview attemptId={review} />;
    if (one(sp.live)) { const { data } = await supabase.rpc("live_quiz_now" as never); return <LiveJoin first={(data ?? null) as unknown as LiveView | null} />; }
    const [{ data, error: testsError }, { data: rulesData }, { data: liveData }, { data: pracData }] = await Promise.all([supabase.rpc("my_tests" as never), supabase.rpc("my_test_rules" as never), supabase.rpc("live_quiz_now" as never), supabase.rpc("practice_tests" as never)]);
    const prac = (pracData ?? {}) as unknown as Record<string, { limit: number | null; tries: number; best: number | null; last: number | null }>;
    const live = liveData as unknown as LiveView | null;
    const rules = (rulesData ?? {}) as unknown as Record<string, Rules>;
    const rows = (data ?? []) as unknown as { id: number; title: string; subject: string; opens_at: string; closes_at: string; minutes: number; attempts: number; used: number; open_attempt: number | null; best: number | null; total: number; to_mark: number; can_review: boolean; has_code: boolean; pass_marks: number | null; questions: number; kind: string; location_mode: string }[];
    if (take) { const r = rows.find((x) => x.id === take); return <ExamScreen title={r?.title ?? "Test"}><TakeTest testId={take} about={{ survey: r?.kind === "survey", practice: !!prac[String(take)], questions: r?.questions ?? 0, minutes: r?.minutes ?? 0, total: r?.total ?? 0, passMarks: r?.pass_marks ?? null, lateMinutes: rules[String(take)]?.late_minutes ?? null, tries: prac[String(take)]?.limit != null ? { used: prac[String(take)].tries, limit: prac[String(take)].limit! } : null }} needsCode={!!r?.has_code && !r.open_attempt} location={(r?.location_mode ?? "off") as "off" | "record" | "inside"} rules={rules[String(take)] ?? null} resume={!!r?.open_attempt} survey={r?.kind === "survey"} practice={!!prac[String(take)]} /></ExamScreen>; }
    const now = nowMs();
    const [{ data: lastAtt }, { data: retakeData }] = rows.length ? await Promise.all([supabase.rpc("my_test_attempts" as never),
      // a retake the invigilator allowed (0634): start_test lets this student start once more, even after the test closed
      exam(supabase).from("test_retake" as never).select("test_id, used_at, attempt_id").gt("until" as never, new Date().toISOString() as never)]) : [{ data: [] }, { data: [] }];
    const retakeRows = (retakeData ?? []) as unknown as { test_id: number; used_at: string | null; attempt_id: number | null }[];
    const retakes = new Set(retakeRows.filter((x) => !x.used_at).map((x) => x.test_id));
    const retakeAttempts = new Set(retakeRows.map((x) => x.attempt_id).filter((x): x is number => x != null));
    const lastOf = new Map(((lastAtt ?? []) as unknown as { test_id: number; attempt_id: number }[]).map((x) => [x.test_id, x.attempt_id]));
    const tests: StudentTest[] = rows.map((t) => {
      const rule = rules[String(t.id)], opens = new Date(t.opens_at).getTime();
      const open = now >= opens && now <= new Date(t.closes_at).getTime();
      const retake = retakes.has(t.id) && !t.open_attempt;
      const p = prac[String(t.id)];   // 1142: practice has its own number of tries (none: any number)
      const canStart = (open && (t.open_attempt || (p ? p.limit == null || t.used < p.limit : t.used < t.attempts))) || retake || (!!t.open_attempt && retakeAttempts.has(t.open_attempt));
      const survey = t.kind === "survey", last = lastOf.get(t.id);
      return {
        id: t.id, title: t.title, subject: t.subject, survey, opens: t.opens_at, closes: t.closes_at, minutes: t.minutes, questions: t.questions,
        stage: canStart ? "open" : now < opens ? "coming" : "over", go: !canStart ? null : t.open_attempt ? "Continue" : retake ? "Retake" : p && p.tries > 0 ? "Try again" : "Start",
        review: (p ? !t.open_attempt : !canStart && now >= opens) && last ? { attempt: last, answers: t.can_review } : null,
        practice: p ? { tries: p.tries, limit: p.limit, last: p.last } : null,
        best: t.best, total: t.total, toMark: t.to_mark, passMarks: t.pass_marks, held: t.best == null && t.used > 0 && !t.open_attempt && !!rule?.held,
        code: t.has_code, location: t.location_mode === "inside" ? "inside" : t.location_mode === "record" || (!survey && !p) ? "record" : null, oneDevice: !survey,
        recorded: !!rule?.proctor, fullscreen: !!rule?.fullscreen, network: !!rule?.ip_rules, lateMinutes: rule?.late_minutes ?? null,
      };
    });
    return <StudentTests now={now} live={live && live.state !== "ended" ? live.title : null} tests={tests} failed={!!testsError} higherEd={session.school.higherEd} />;
  }

  // ---------- teachers ----------
  const live = Number(one(sp.live)) || 0;
  if (live) {
    const { data } = await supabase.rpc("live_quiz_host" as never, { p_id: live } as never);
    return data ? <LiveHost key={live} first={data as unknown as HostView} /> : <div><PageHead title="Live quiz" back={{ href: "?live=list", label: "Live quiz" }} /><p>Only the teacher of this subject can open this quiz.</p></div>;
  }
  const q = supabase.from("teacher_allotment").select("section_id, subject_id, section:section_id(name, class:class_id(name)), subject:subject_id(name)").eq("academic_year_id", year.id).not("subject_id", "is", null);
  const { data: al } = session.seesAll ? await q.limit(2000) : await q.eq("staff_id", session.staffId ?? 0);
  const pairs: Pair[] = [...new Map(((al ?? []) as unknown as { section_id: number; subject_id: number; section: { name: string; class: { name: string } | null } | null; subject: { name: string } | null }[])
    .map((r) => [`${r.section_id}:${r.subject_id}`, { section_id: r.section_id, subject_id: r.subject_id, label: `${r.section?.class?.name ?? ""}-${r.section?.name ?? ""}`, subject: r.subject?.name ?? "" }])).values()];
  const edit = Number(one(sp.edit)) || 0, results = Number(one(sp.results)) || 0, attempt = Number(one(sp.attempt)) || 0;
  const [{ data: mine }, { data: uniData }, { data: originData }, { data: flagData }] = await Promise.all([
    supabase.rpc("my_set_tests" as never), supabase.rpc("university_tests" as never), supabase.rpc("campus_test_origins" as never), supabase.rpc("test_flags" as never)]);
  const { data: pracData } = await supabase.rpc("practice_tests" as never);
  const prac = (pracData ?? {}) as unknown as Record<string, { limit: number | null }>;
  const flags = (flagData ?? {}) as unknown as Record<string, { proctor: boolean; exam: boolean; results_mode: string; released: boolean; marks_sent: boolean; runs: boolean; act: boolean }>;
  // university-wide tests: those this person sends to campuses, and this campus's copies of them
  const uniIds = new Set(((uniData ?? []) as unknown as { id: number }[]).map((x) => x.id));
  const origins = new Map(((originData ?? []) as unknown as { test_id: number; university: string | null; from_campus: string; opens_at: string; closes_at: string; location_mode: string;
    my_opens: string; my_closes: string; my_location: string; my_zones: number[]; published: boolean }[]).map((x) => [x.test_id, x]));
  const runsCampus = isExamsDept(session) || session.isAdminScope;
  const tests = (mine ?? []) as unknown as { id: number; title: string; subject: string; sections: string; opens_at: string; closes_at: string; published: boolean; attempts: number; to_mark: number; my_role: string; location_mode: string; kind: string; anonymous: boolean }[];
  const back = { href: "/dashboard/tests", label: "Tests" };
  const stop = (line: string) => <div><PageHead title="Test" back={back} /><p>{line}</p></div>;
  const about = (t: (typeof tests)[number]) => <FactBlocks facts={[["Subject", t.subject], ["For", t.sections], ["Opens", when(t.opens_at)], ["Closes", when(t.closes_at)]]} />;
  const people = async () => (((await supabase.from("staff").select("id, full_name").order("full_name").limit(1000)).data ?? []) as { id: number; full_name: string }[]).map((x) => ({ id: x.id, name: x.full_name }));
  const send = Number(one(sp.send)) || 0, uni = Number(one(sp.uni)) || 0, campusCopy = Number(one(sp.campus)) || 0, invigilate = Number(one(sp.invigilate)) || 0;
  if (send || uni) {
    const id = send || uni;
    const t = tests.find((x) => x.id === id);
    if (!t || !uniIds.has(id)) return stop("Only the university can send this test to campuses.");
    const [{ data: cs }, { data: sm }] = await Promise.all([supabase.rpc("test_campuses" as never, { p_test: id } as never), supabase.rpc("university_test_summary" as never, { p_test: id } as never)]);
    return (
      <div>
        <PageHead title={t.title} back={back} />
        <Tabs label="This test" items={[{ href: `?send=${id}`, label: "Send to campuses", active: !!send }, { href: `?uni=${id}`, label: "Results of all campuses", active: !send }]} />
        {send ? <SendToCampuses testId={id} campuses={(cs ?? []) as unknown as CampusRow[]} /> : <UniversitySummary title={t.title} rows={(sm ?? []) as unknown as UniSummaryRow[]} />}
      </div>
    );
  }
  if (campusCopy) {
    const t = tests.find((x) => x.id === campusCopy), o = origins.get(campusCopy);
    if (!t || !o || !runsCampus) return stop("The campus's examinations department sets this test.");
    const { data: z } = await supabase.rpc("list_geo_zones" as never);
    return (
      <div>
        <PageHead title={t.title} back={back} />
        <CampusCopySettings testId={t.id} from={o.university ?? o.from_campus} opens={o.my_opens} closes={o.my_closes} uniOpens={o.opens_at} uniCloses={o.closes_at} location={o.my_location} uniLocation={o.location_mode}
          zoneIds={o.my_zones ?? []} zones={((z ?? []) as unknown as { id: number; name: string; radius_m: number; active?: boolean }[]).filter((x) => x.active !== false)} published={o.published} />
      </div>
    );
  }
  if (invigilate) {
    const t = tests.find((x) => x.id === invigilate);
    if (!t || !(runsCampus || t.my_role === "setter")) return stop("Only the examinations department or the test's teacher can pick invigilators.");
    const [{ data: ids }, staff] = await Promise.all([supabase.rpc("test_invigilator_ids" as never, { p_test: t.id } as never), people()]);
    return <div><PageHead title={`Invigilators of ${t.title}`} back={back} />{about(t)}<div><InvigilatorPicker testId={t.id} initial={((ids ?? []) as unknown as number[]).map(Number)} staff={staff} /></div></div>;
  }
  if (one(sp.live)) { const { data } = await supabase.rpc("live_quizzes" as never); return <LiveQuizzes rows={(data ?? []) as unknown as QuizRow[]} pairs={pairs} />; }
  if (one(sp.bank)) return <BankManager subjects={[...new Map(pairs.map((p) => [p.subject_id, p.subject])).entries()].map(([id, name]) => ({ id, name }))} />;
  const watch = Number(one(sp.monitor)) || 0;
  if (watch) {
    const t = tests.find((x) => x.id === watch);
    if (!t) return stop("You can't watch this test.");
    const live = t.my_role !== "exams";
    // every test (not surveys) has the live view: one device per attempt, second devices and where they are (0820)
    const proctored = !!flags[String(t.id)]?.proctor || !!flags[String(t.id)]?.exam || t.kind !== "survey";
    const view = one(sp.view) === "students" || !proctored ? "students" : "proctor";
    return (
      <div>
        <PageHead title={t.title} back={back} />
        {proctored && <Tabs label="This test" items={[{ href: `?monitor=${t.id}&view=proctor`, label: "Proctoring", active: view === "proctor" }, { href: `?monitor=${t.id}&view=students`, label: "Students and location", active: view === "students" }]} />}
        {about(t)}
        {view === "proctor" ? <ProctorPanel testId={t.id} /> : <TestMonitor testId={t.id} title={t.title} live={live} locationMode={t.location_mode} survey={t.kind === "survey"} />}
      </div>
    );
  }
  if (one(sp.new) || edit) {
    const [{ data: t }, { data: z }, staff] = await Promise.all([
      edit ? supabase.rpc("test_for_teacher" as never, { p_id: edit } as never) : Promise.resolve({ data: null }), supabase.rpc("list_geo_zones" as never), people()]);
    const survey = one(sp.new) === "survey" || (t as unknown as { kind?: string } | null)?.kind === "survey";
    return <TestBuilder key={edit || one(sp.new) || "new"} pairs={pairs} survey={survey} initial={(t ?? null) as never} zones={(z ?? []) as unknown as { id: number; name: string; radius_m: number }[]} staff={staff} />;
  }
  if (attempt && !results) return <div><PageHead title="Answers" back={back} /><div><Answers attemptId={attempt} /></div></div>;
  if (results) {
    if (prac[String(results)]) {
      const [{ data: pr }, { data: meta }] = await Promise.all([supabase.rpc("practice_results" as never, { p_test: results } as never), supabase.rpc("test_for_teacher" as never, { p_id: results } as never)]);
      const summary = one(sp.tab) === "summary";
      return (
        <div>
          <PageHead title={(meta as unknown as { title?: string } | null)?.title ?? "Practice test"} back={back} />
          <Tabs label="Results" items={[{ href: `?results=${results}`, label: "Students", active: !summary }, { href: `?results=${results}&tab=summary`, label: "Summary", active: summary }]} />
          {summary ? <TestSummary testId={results} /> : <PracticeResults rows={(pr ?? []) as unknown as PracticeRow[]} />}
        </div>
      );
    }
    const [{ data }, { data: meta }] = await Promise.all([supabase.rpc("test_results" as never, { p_test: results } as never), supabase.rpc("test_for_teacher" as never, { p_id: results } as never)]);
    const rows = (data ?? []) as unknown as ResultRow[];
    const title = (meta as unknown as { title?: string } | null)?.title ?? "Results", isSurvey = (meta as unknown as { kind?: string } | null)?.kind === "survey";
    const summary = one(sp.tab) === "summary", fl = flags[String(results)];
    const { data: ty } = fl?.runs && !isSurvey && !fl.exam ? await exam(supabase).from("assessment_type").select("id, name").order("id") : { data: [] };
    return (
      <div>
        <PageHead title={title} back={back}>
          <ResultsCsv title={title} rows={rows} />
          {fl?.runs && !isSurvey && <ResultsActions testId={results} exam={fl.exam} released={fl.released} manual={fl.results_mode === "manual"} marksSent={fl.marks_sent} types={(ty ?? []) as { id: number; name: string }[]} />}
        </PageHead>
        <Tabs label="Results" items={[{ href: `?results=${results}&tab=responses`, label: "Responses", active: !summary }, { href: `?results=${results}&tab=summary`, label: "Summary", active: summary }]} />
        {summary ? <TestSummary testId={results} survey={isSurvey} /> : <Responses rows={rows} survey={isSurvey} startOpen={attempt || null} />}
      </div>
    );
  }

  const now = nowMs();
  const stage = (t: (typeof tests)[number]) => (!t.published ? "draft" : now < Date.parse(t.opens_at) ? "coming" : now <= Date.parse(t.closes_at) ? "open" : "over");
  const word = { draft: "Draft", coming: "Coming", open: "Open now", over: "Over" };
  const toMark = tests.reduce((n, t) => n + t.to_mark, 0), openNow = tests.filter((t) => stage(t) === "open").length, drafts = tests.filter((t) => stage(t) === "draft").length;
  return (
    <div>
      <PageHead title="Tests">
        {pairs.length > 0 && <><Btn href="?bank=1">Question bank</Btn><Btn href="?live=list">Live quiz</Btn><Btn href="?new=survey">New survey</Btn></>}
        {isExamsDept(session) && <Btn href="/dashboard/exam-cell/online">Online exams from the timetable</Btn>}
        {pairs.length > 0 && <Btn kind="primary" icon="new" href="?new=1">New test</Btn>}
      </PageHead>
      {tests.length > 0 && <Figures items={[{ title: "Open now", value: openNow }, { title: "Written answers to mark", value: toMark, bad: toMark > 0 }, { title: "Drafts", value: drafts }, { title: "Tests and surveys", value: tests.length }]} />}
      <Records art="no-exams" label="Tests" search="Find a test" none="No tests right now"
        filters={[{ key: "stage", label: "Status", options: [{ value: "", label: "Any" }, ...Object.entries(word).map(([value, label]) => ({ value, label }))] }, { key: "kind", label: "Kind", options: [{ value: "", label: "Tests and surveys" }, { value: "test", label: "Tests" }, { value: "survey", label: "Surveys" }] }]}
        columns={[{ label: "Title" }, { label: "Subject", width: "16%", wide: true }, { label: "For", width: "16%", wide: true }, { label: "Closes", width: "15%" }, { label: "Status", width: "10%" }, { label: "Submitted", width: "10%", align: "right" }, { label: "To mark", width: "9%", align: "right" }]}
        rows={tests.map((t): RecordRow => {
          const o = origins.get(t.id), fl = flags[String(t.id)], setter = t.my_role === "setter", st = stage(t);
          return {
            id: t.id, name: t.title,
            phone: { title: t.title, line: t.sections, act: t.to_mark ? "Mark" : "Open", chips: [{ text: st === "open" ? `Open till ${when(t.closes_at)}` : word[st], tone: st === "open" ? "good" : undefined }] },
            find: `${t.subject} ${t.sections}`, tags: { stage: st, kind: t.kind === "survey" ? "survey" : "test" },
            cells: [prac[String(t.id)] ? `${t.title}, practice` : t.title, t.subject, t.sections, when(t.closes_at), word[st], t.attempts || "", t.to_mark ? <span key="m" className="font-semibold text-down">{t.to_mark}</span> : ""],
            body: <Facts facts={[["Kind", t.kind === "survey" ? (t.anonymous ? "Survey, anonymous" : "Survey") : fl?.exam ? "Online exam" : prac[String(t.id)] ? "Practice test" : "Test"], ["Subject", t.subject], ["For", t.sections], ["Opens", when(t.opens_at)], ["Closes", when(t.closes_at)], ["Submitted", t.attempts], ["To mark", t.to_mark || null],
              ["Proctored", fl?.proctor ? "Yes" : null], ["Results", fl?.results_mode === "manual" ? (fl.released ? "Released" : "Held") : null], ["From", o ? o.university ?? o.from_campus : null], ["Sent to campuses", uniIds.has(t.id) ? "A university test" : null], ["Your part", t.my_role === "invigilator" ? "Invigilator" : null]]} />,
            foot: <div className="flex flex-wrap gap-2">
              {setter && <Btn kind="primary" href={`?results=${t.id}`}>Results</Btn>}
              <Btn kind={setter ? "secondary" : "primary"} href={`?monitor=${t.id}`}>{t.my_role === "exams" ? "Summary of students" : "Watch"}</Btn>
              {setter && !o && <Btn href={`?edit=${t.id}`}>Edit</Btn>}
              {(runsCampus || setter) && <Btn href={`?invigilate=${t.id}`}>Invigilators</Btn>}
              {o && runsCampus && <Btn href={`?campus=${t.id}`}>Set for this campus</Btn>}
              {uniIds.has(t.id) && <><Btn href={`?send=${t.id}`}>Send to campuses</Btn><Btn href={`?uni=${t.id}`}>All campuses</Btn></>}
            </div>,
          };
        })} />
    </div>
  );
}
