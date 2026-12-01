import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireStudent } from "@/lib/context";
import { loose } from "@/lib/loose";
import { ATTEMPT_STATUS } from "@/lib/tests";
import { PageHeader, Section, Empty, Status, Table, td, Kpi, kpiStrip, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { boardOpt } from "../../actions";

export const metadata = { title: "Test result" };
export const dynamic = "force-dynamic";

type Res = { attempt: number; test: string; status: string; score: number; max_score: number; correct: number; wrong: number; skipped: number; passed: boolean | null;
  pass_mark: number | null; by_topic: Record<string, { correct: number; total: number; score: number; max: number }>; on_board: boolean; leaderboard: boolean; key_shown: boolean;
  questions: { id: number; topic: string; kind: string; body: string; options: string[]; given: unknown; answer: unknown; explanation: string | null }[] | null };
type Board = { rank: number; name: string; programme: string | null; score: number; max_score: number; me: boolean };

function show(kind: string, options: string[], v: unknown): string {
  if (v == null) return "Not answered";
  if (kind === "numeric") return typeof v === "object" ? String((v as { value: number }).value) : String(v);
  const arr = Array.isArray(v) ? (v as number[]) : [];
  return arr.map((i) => options[i] ?? "?").join(", ") || "Not answered";
}

export default async function TestResult({ params }: { params: Promise<{ id: string }> }) {
  const c = await requireStudent();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const L = loose(c.db);
  const { data, error } = await L.rpc("test_result", { p_org: c.org.id, p_attempt: id });
  if (error) { if (/still running/.test(error.message)) redirect(`/s/tests/take/${id}`); notFound(); }
  const r = data as Res;
  const testId = (await L.from("test_attempt").select("test_id").eq("id", id).maybeSingle()).data?.test_id as number | undefined;
  const board = r.leaderboard && testId ? ((await L.rpc("test_leaderboard", { p_org: c.org.id, p_test: testId })).data ?? []) as Board[] : [];
  const topics = Object.entries(r.by_topic ?? {});
  return (
    <div className="max-w-[900px] space-y-4">
      <PageHeader title={r.test} sub={ATTEMPT_STATUS[r.status] ?? r.status}><Link href="/s/tests" className={btnGhost}>All tests</Link></PageHeader>
      <div className={kpiStrip}>
        <Kpi label="Score" value={`${r.score} / ${r.max_score}`} sub={r.pass_mark != null ? `Pass mark ${r.pass_mark}` : undefined} />
        <Kpi label="Right" value={r.correct} /><Kpi label="Wrong" value={r.wrong} /><Kpi label="Skipped" value={r.skipped} />
      </div>
      {r.passed != null && <Status tone={r.passed ? "ok" : "bad"}>{r.passed ? "Passed" : "Not passed"}</Status>}
      <Section title="By topic" flush>
        {topics.length ? (
          <Table head={[{ label: "Topic" }, { label: "Right", right: true }, { label: "Score", right: true }]}>
            {topics.map(([k, v]) => <tr key={k}><td className={td}>{k}</td><td className={td + " text-right"}>{v.correct} / {v.total}</td><td className={td + " text-right"}>{v.score} / {v.max}</td></tr>)}
          </Table>
        ) : <Empty>No topics.</Empty>}
      </Section>
      {r.leaderboard && (
        <Section title="Leaderboard" desc="Only students who chose to appear." right={
          <ActionForm action={boardOpt}><input type="hidden" name="attempt" value={r.attempt} /><input type="hidden" name="on" value={r.on_board ? "0" : "1"} /><Submit className={btnGhost}>{r.on_board ? "Take me off" : "Show me on it"}</Submit></ActionForm>} flush>
          {board.length ? (
            <Table head={[{ label: "#" }, { label: "Name" }, { label: "Programme" }, { label: "Score", right: true }]}>
              {board.map((b, i) => <tr key={i} className={b.me ? "font-medium" : ""}><td className={td}>{b.rank}</td><td className={td}>{b.name}</td><td className={td}>{b.programme ?? ""}</td><td className={td + " text-right"}>{b.score} / {b.max_score}</td></tr>)}
            </Table>
          ) : <Empty>No one on it yet.</Empty>}
        </Section>
      )}
      <Section title="Answers">
        {r.key_shown && r.questions ? (
          <ol className="space-y-3">
            {r.questions.map((q, n) => (
              <li key={q.id} className="text-[13.5px]">
                <p className="text-cx-text">{n + 1}. {q.body}</p>
                <p className="text-cx-muted">Your answer: {show(q.kind, q.options, q.given)} · Right answer: {show(q.kind, q.options, q.answer)}</p>
                {q.explanation && <p className="text-cx-text-2">{q.explanation}</p>}
              </li>
            ))}
          </ol>
        ) : <p className="text-[13.5px] text-cx-muted">The answers are shown after the test closes, if your placement office allows it. <Link href="/s/tests" className={linkCls}>Back to tests</Link></p>}
      </Section>
    </div>
  );
}
