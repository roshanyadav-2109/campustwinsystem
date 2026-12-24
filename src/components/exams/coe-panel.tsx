import { getCoeSummary } from "@/components/dashboards/higher-ed/data";
import { GoRow } from "@/components/teacher/go-row";
import tb from "@/components/teacher/teacher.module.css";
import { Btn, Chip } from "@/ui/parts";
import { Insight, InsightRow, OpenButton } from "@/ui/kit";
import { TableHead } from "./desk-parts";
import { num } from "./fmt";

const CELL = "/dashboard/exam-cell";
const of = (done: number, all: number) => (all ? `${num(done)} of ${num(all)}` : num(done));

// The year's exams on the Home of someone who holds an exam position as well as another one: how far each exam is, and what waits.
export async function CoePanel() {
  const s = await getCoeSummary();
  if (!s) return null;
  return (
    <section aria-label="Exams" className="mb-9">
      <TableHead title="Exams this year"><Btn size={28} href={CELL}>Exam cell</Btn></TableHead>
      <InsightRow className="mb-4! [&>section]:min-h-0!">
        <Insight title="Revaluation requests" href="/dashboard/revaluation" figure={num(s.reval_pending)} />
        <Insight title="Supplementary to publish" href="/dashboard/supplementary" figure={num(s.supp_pending)} />
        <Insight title="Transcripts requested" href="/dashboard/transcripts" figure={num(s.transcripts_pending)} />
      </InsightRow>
      {!s.sessions.length ? <p>No exams this year yet</p> : (
        <table className={`w-full text-left ${tb.table}`}>
          <thead><tr><th>Exam</th><th className="max-lg:hidden">Registered</th><th className="max-lg:hidden">Hall tickets</th><th className="max-lg:hidden">Papers received</th><th>Exams held</th><th className="max-lg:hidden">Evaluated</th><th className="max-lg:hidden">Moderated</th>
            {s.sessions.some((x) => x.shortage_allowed > 0) && <th className="max-lg:hidden">Allowed despite shortage</th>}<th>Results</th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
          <tbody>{s.sessions.map((x) => (
            <GoRow key={x.id} href={CELL}>
              <th scope="row">{x.name}</th>
              <td className="tabular-nums max-lg:hidden">{num(x.registrations)}</td><td className="tabular-nums max-lg:hidden">{num(x.admit_cards)}</td>
              <td className="tabular-nums max-lg:hidden">{of(x.papers_received, x.papers)}</td><td className="tabular-nums">{of(x.papers_held, x.papers)}</td>
              <td className="tabular-nums max-lg:hidden">{of(x.evaluated, x.scripts)}</td><td className="tabular-nums max-lg:hidden">{of(x.moderated, x.scripts)}</td>
              {s.sessions.some((y) => y.shortage_allowed > 0) && <td className="tabular-nums max-lg:hidden">{num(x.shortage_allowed)}</td>}
              <td>{x.published ? <Chip tone="ok">Published</Chip> : <Chip>Not published</Chip>}</td>
              <td className="kc-go"><OpenButton href={CELL} label={`Exam cell, ${x.name}`} /></td>
            </GoRow>))}
          </tbody>
        </table>
      )}
    </section>
  );
}
