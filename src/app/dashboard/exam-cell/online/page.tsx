import Link from "@/components/ui/hover-link";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { OnlineExamButton } from "@/components/proctor/online-exam-button";

type PaperRow = { paper_id: number; session: string; class: string; subject: string; component: string | null; exam_date: string; starts_at: string | null; ends_at: string | null; max_marks: number;
  test_id: number | null; published: boolean | null; questions: number; submitted: number; released: boolean | null; marks_sent: boolean | null };

// The examinations department runs exam-timetable papers as proctored online exams (no camera): made from the paper's
// date and times, questions set by the department (subject teachers cannot read them), results held until released,
// marks into the paper's marks list.
export default async function OnlineExamsPage() {
  const denied = await guardTab("/dashboard/exam-cell");
  if (denied) return denied;
  const session = await getSession();
  if (!session) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("online_exam_papers" as never);
  const rows = (data ?? []) as unknown as PaperRow[];
  const t = (x: string | null) => (x ? x.slice(0, 5) : "");
  return (
    <div className="space-y-4">
      <PageHeader title="Online exams" description="Take any paper of this year's exam timetable online: proctored without a camera (full screen, window switches, copy and paste, network and named device, one device at a time), with a live view for invigilators." />
      <Link href="/dashboard/exam-cell" className="text-[13px] text-[#0F6CBD] hover:underline">Back to the exam cell</Link>
      {error ? <p className="text-[13px] text-ink-700">Only the examinations department sets online exams.</p> : (
        <Card><CardBody className="p-0">{rows.length === 0 ? <p className="px-4 py-3 text-[13px] text-ink-500">No papers in this year&apos;s exam timetable yet.</p> : (
          <table className="w-full text-[13px]"><thead><tr className="text-left text-[12px] text-ink-500"><th className="px-4 py-2 font-normal">Paper</th><th className="px-2 font-normal">When</th><th className="px-2 font-normal">Online exam</th><th className="px-4" /></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.paper_id} className="border-t border-hair">
                <td className="px-4 py-2"><b>{r.subject}</b>{r.component && r.component !== "Theory" ? ` (${r.component})` : ""}<span className="block text-[12px] text-ink-500">{r.session} · {r.class} · {Number(r.max_marks)} marks</span></td>
                <td className="px-2 py-2 tabular">{new Date(r.exam_date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} {t(r.starts_at)}{r.ends_at ? `-${t(r.ends_at)}` : ""}</td>
                <td className="px-2 py-2">{r.test_id == null ? <span className="text-ink-500">not online</span>
                  : <span>{r.published ? <span className="text-up">published</span> : <span className="text-ink-500">draft</span>} · {r.questions} question{r.questions === 1 ? "" : "s"} · {r.submitted} submitted{r.released ? " · results released" : ""}{r.marks_sent ? " · marks sent" : ""}</span>}</td>
                <td className="px-4 py-2 text-right">{r.test_id == null ? <OnlineExamButton paperId={r.paper_id} />
                  : <><Link href={`/dashboard/tests?edit=${r.test_id}`} className="text-[#0F6CBD] hover:underline">Questions and rules</Link> · <Link href={`/dashboard/tests?invigilate=${r.test_id}`} className="text-[#0F6CBD] hover:underline">Invigilators</Link> · <Link href={`/dashboard/tests?monitor=${r.test_id}`} className="text-[#0F6CBD] hover:underline">Live view</Link> · <Link href={`/dashboard/tests?results=${r.test_id}`} className="text-[#0F6CBD] hover:underline">Results</Link></>}</td>
              </tr>))}</tbody></table>)}</CardBody></Card>)}
    </div>
  );
}
