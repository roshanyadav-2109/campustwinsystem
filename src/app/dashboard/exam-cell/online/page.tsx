import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { istToday } from "@/lib/clock";
import { createClient } from "@/lib/supabase/server";
import { Note, PageHead } from "@/ui/parts";
import { OnlineExams, type OnlinePaper } from "@/components/exams/online-exams";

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
  return (
    <div>
      <PageHead title="Online exams" back={{ href: "/dashboard/exam-cell", label: "Exam cell" }} />
      {error ? <Note ok={false}>Only the examinations department sets online exams.</Note> : <OnlineExams rows={(data ?? []) as unknown as OnlinePaper[]} today={istToday()} />}
    </div>
  );
}
