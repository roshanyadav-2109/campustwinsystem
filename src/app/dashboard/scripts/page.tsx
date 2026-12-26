import { exam } from "@/lib/exam-db";
import { guardTab } from "@/lib/access";
import { getSession, getCurrentYear } from "@/lib/session";
import { Btn, Empty, PageHead } from "@/ui/parts";
import { ExamFilter } from "@/components/exams/desk-parts";
import { createClient } from "@/lib/supabase/server";
import { ScriptsDesk, MyScripts, type PaperProgress, type MyScript } from "@/components/exams/scripts";

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// Coded answer scripts: the confidential section codes and decodes; evaluators mark by code.
export default async function ScriptsPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/scripts");
  if (denied) return denied;
  const [session, year, sp] = await Promise.all([getSession(), getCurrentYear(), searchParams]);
  if (!session) return null;
  const supabase = await createClient();
  const confidential = session.accessTypes.includes("confidential") || session.accessTypes.includes("exams_head");
  const { data: mine } = await supabase.rpc("my_scripts" as never);
  let progress: PaperProgress[] = []; let sessions: { id: number; name: string }[] = []; let sessionId = 0; let staff: { id: number; name: string }[] = [];
  if (confidential && year) {
    const { data: ses } = await exam(supabase).from("exam_session" as never).select("id, name").eq("academic_year_id", year.id).order("created_at", { ascending: false });
    sessions = (ses ?? []) as unknown as { id: number; name: string }[];
    sessionId = Number(one(sp.session)) || sessions[0]?.id || 0;
    const [{ data: pr }, { data: st }] = await Promise.all([
      sessionId ? supabase.rpc("script_progress" as never, { p_session: sessionId } as never) : Promise.resolve({ data: [] }),
      supabase.from("staff").select("id, full_name").in("role", ["subject_teacher", "class_teacher"]).order("full_name").limit(1000),
    ]);
    progress = (pr ?? []) as unknown as PaperProgress[];
    staff = (st ?? []).map((x) => ({ id: x.id, name: x.full_name }));
  }
  const own = (mine ?? []) as unknown as MyScript[];
  return (
    <div>
      <PageHead title="Answer scripts" />
      {own.length > 0 && <MyScripts rows={own} titled={confidential} />}
      {confidential && (sessionId
        ? <ScriptsDesk key={sessionId} rows={progress} staff={staff} titled={own.length > 0} filter={<ExamFilter sessions={sessions} sessionId={sessionId} />} />
        : <Empty art="no-exams" icon="exams" title="No exams this year yet" action={<Btn href="/dashboard/exam-timetable">Exam timetable</Btn>} />)}
      {!confidential && own.length === 0 && <Empty icon="exams" title="No scripts to mark" />}
    </div>
  );
}
