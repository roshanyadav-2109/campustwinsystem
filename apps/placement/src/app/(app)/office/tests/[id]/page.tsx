import { notFound } from "next/navigation";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { ATTEMPT_STATUS, Q_KIND, TEST_STATUS, audienceText } from "@/lib/tests";
import { PageHeader, Section, Empty, Status, Table, td, inputBase, labelCls, btnPrimary, btnGhost, Kpi, kpiStrip } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { TestForm, type Test } from "../form";
import { pickRandom, setQuestions, setTestStatus } from "../actions";

export const metadata = { title: "Mock test" };
export const dynamic = "force-dynamic";

type Q = { id: number; topic: string; kind: string; body: string; marks: number; difficulty: string };
type Report = { summary: { attempts: number; students: number; avg: number | null; max: number | null; min: number | null; passed: number; running: number };
  by_topic: { topic: string; attempts: number; avg_pct: number | null }[]; questions: { id: number; seq: number; topic: string; body: string; answered: number; correct: number }[] };
type Attempt = { id: number; student_id: number; attempt_no: number; status: string; score: number | null; max_score: number | null; passed: boolean | null; submitted_at: string | null };

export default async function OfficeTest({ params }: { params: Promise<{ id: string }> }) {
  const c = await requireOffice();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const L = loose(c.db);
  const [tr, tq, bank, rep, att, trainings] = await Promise.all([
    L.from("test").select("*").eq("org_id", c.org.id).eq("id", id).maybeSingle(),
    c.isStaff ? L.from("test_question").select("question_id, seq").eq("test_id", id).order("seq") : Promise.resolve({ data: [] }),
    c.isStaff ? L.from("question_bank").select("id, topic, kind, body, marks, difficulty").eq("org_id", c.org.id).eq("active", true).order("topic").order("id").limit(1000) : Promise.resolve({ data: [] }),
    L.rpc("test_report", { p_org: c.org.id, p_test: id }),
    L.from("test_attempt").select("id, student_id, attempt_no, status, score, max_score, passed, submitted_at").eq("test_id", id).order("score", { ascending: false, nullsFirst: false }).limit(500),
    L.from("training").select("id, name").eq("org_id", c.org.id).limit(200),
  ]);
  const t = tr.data as Test | null;
  if (!t) notFound();
  const chosen = new Set(((tq.data ?? []) as { question_id: number }[]).map((x) => x.question_id));
  const qs = (bank.data ?? []) as Q[];
  const r = rep.data as Report | null;
  const attempts = (att.data ?? []) as Attempt[];
  const sIds = [...new Set(attempts.map((a) => a.student_id))];
  const studs = sIds.length ? await L.from("student").select("id, full_name, roll_number").in("id", sIds) : { data: [] };
  const who = new Map(((studs.data ?? []) as { id: number; full_name: string; roll_number: string }[]).map((s) => [s.id, `${s.full_name} (${s.roll_number})`]));
  const locked = attempts.length > 0;
  const topics = [...new Set(qs.map((q) => q.topic))];
  return (
    <div className="space-y-4">
      <PageHeader title={t.title} sub={`${TEST_STATUS[t.status] ?? t.status} · ${audienceText(t.audience)} · ${t.duration_min} minutes · ${chosen.size || (r?.questions.length ?? 0)} questions`}>
        {c.isStaff && (
          <span className="flex gap-2">
            {t.status !== "published" && t.status !== "closed" && <ActionForm action={setTestStatus}><input type="hidden" name="test" value={t.id} /><input type="hidden" name="status" value="published" /><Submit className={btnPrimary}>Open to students</Submit></ActionForm>}
            {t.status === "published" && <ActionForm action={setTestStatus}><input type="hidden" name="test" value={t.id} /><input type="hidden" name="status" value="closed" /><Submit className={btnGhost}>Close</Submit></ActionForm>}
            {t.status === "closed" && <ActionForm action={setTestStatus}><input type="hidden" name="test" value={t.id} /><input type="hidden" name="status" value="published" /><Submit className={btnGhost}>Open again</Submit></ActionForm>}
          </span>
        )}
      </PageHeader>
      {r && r.summary.attempts > 0 && (
        <>
          <div className={kpiStrip}>
            <Kpi label="Students" value={r.summary.students} /><Kpi label="Attempts" value={r.summary.attempts} sub={r.summary.running ? `${r.summary.running} running` : undefined} />
            <Kpi label="Average" value={r.summary.avg ?? "—"} /><Kpi label="Highest" value={r.summary.max ?? "—"} /><Kpi label="Passed" value={r.summary.passed} />
          </div>
          <Section title="By topic" flush>
            <Table head={[{ label: "Topic" }, { label: "Attempts", right: true }, { label: "Average score", right: true }]}>
              {r.by_topic.map((x) => <tr key={x.topic}><td className={td}>{x.topic}</td><td className={td + " text-right"}>{x.attempts}</td><td className={td + " text-right"}>{x.avg_pct != null ? `${x.avg_pct}%` : ""}</td></tr>)}
            </Table>
          </Section>
          <Section title="By question" flush>
            <Table head={[{ label: "#" }, { label: "Question" }, { label: "Answered", right: true }, { label: "Right", right: true }]}>
              {r.questions.map((x) => <tr key={x.id}><td className={td}>{x.seq}</td><td className={td}>{x.body}<div className="text-[12.5px] text-cx-muted">{x.topic}</div></td><td className={td + " text-right"}>{x.answered}</td>
                <td className={td + " text-right"}>{x.answered ? `${Math.round((100 * x.correct) / x.answered)}%` : ""}</td></tr>)}
            </Table>
          </Section>
          <Section title="Attempts" flush>
            <Table head={[{ label: "Student" }, { label: "Try", right: true }, { label: "Score", right: true }, { label: "Result" }, { label: "Finished" }]}>
              {attempts.map((a) => <tr key={a.id}><td className={td}>{who.get(a.student_id) ?? "Student"}</td><td className={td + " text-right"}>{a.attempt_no}</td>
                <td className={td + " text-right"}>{a.score != null ? `${a.score} / ${a.max_score}` : ""}</td>
                <td className={td}>{a.passed == null ? ATTEMPT_STATUS[a.status] : <Status tone={a.passed ? "ok" : "bad"}>{a.passed ? "Passed" : "Not passed"}</Status>}</td>
                <td className={td}>{a.submitted_at ? fmtWhen(a.submitted_at) : ATTEMPT_STATUS[a.status]}</td></tr>)}
            </Table>
          </Section>
        </>
      )}
      {c.isStaff && !locked && (
        <Section title="Questions" desc="Tick the questions for this test. Questions are shown in this order unless shuffled." flush>
          {qs.length ? (
            <ActionForm action={setQuestions}>
              <input type="hidden" name="test" value={t.id} />
              <ul className="max-h-[480px] divide-y divide-cx-line overflow-y-auto">
                {qs.map((q) => (
                  <li key={q.id} className="px-5 py-2"><label className="flex items-start gap-2 text-[13.5px]"><input type="checkbox" name="q" value={q.id} defaultChecked={chosen.has(q.id)} className="mt-1" />
                    <span><span className="text-cx-text">{q.body.slice(0, 200)}</span><span className="block text-[12.5px] text-cx-muted">{q.topic} · {Q_KIND[q.kind] ?? q.kind} · {q.difficulty} · {q.marks} marks</span></span></label></li>
                ))}
              </ul>
              <div className="border-t border-cx-line p-4"><Submit className={btnPrimary}>Save the question list</Submit></div>
            </ActionForm>
          ) : <Empty>The question bank is empty. Add questions first.</Empty>}
          {qs.length > 0 && (
            <ActionForm action={pickRandom} className="flex flex-wrap items-end gap-3 border-t border-cx-line p-4">
              <input type="hidden" name="test" value={t.id} />
              <div><label htmlFor="rt" className={labelCls}>Add at random from topic</label><select id="rt" name="topic" className={inputBase}><option value="">Any topic</option>{topics.map((x) => <option key={x} value={x}>{x}</option>)}</select></div>
              <div><label htmlFor="rd" className={labelCls}>Difficulty</label><select id="rd" name="difficulty" className={inputBase}><option value="">Any</option><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select></div>
              <div><label htmlFor="rn" className={labelCls}>How many</label><input id="rn" name="n" type="number" min={1} max={100} defaultValue={10} className={inputBase + " w-20"} /></div>
              <Submit className={btnGhost}>Add</Submit>
            </ActionForm>
          )}
        </Section>
      )}
      {c.isStaff && <Section title="Settings"><TestForm t={t} locked={locked} trainings={(trainings.data ?? []) as { id: number; name: string }[]} /></Section>}
    </div>
  );
}
