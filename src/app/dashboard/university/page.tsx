import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { switchCampus } from "./actions";
import { createClient } from "@/lib/supabase/server";
import { CsvButton } from "@/components/courses/csv-button";
import { TransferRequests, type TransferRequestRow } from "@/components/university/transfer-requests";
import { CommonExam } from "@/components/university/common-exam";
import { CentralValuation } from "@/components/university/central-valuation";
import { UniversityChart, type UniChart } from "@/components/university/university-chart";
import { CopyCatalogue, TransferStudent, type ExamRow, type TransferRow } from "@/components/university/central-tools";
import { Figures } from "@/components/lead/figures";
import { Facts, None, PanelButton, Records } from "@/components/student/record-list";
import { Btn, Empty, PageHead, Tabs } from "@/ui/parts";
import { CampusStudents } from "@/components/university/campus-students";
import { StudentName } from "@/ui/student-name";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

// Central university admin's cross-campus view: every campus of the university
// with headline counts, and a one-click switch into any campus (which scopes the
// rest of the app to it). Only a central admin (profile.university_id set) reaches
// this; everyone else is redirected to their normal dashboard.
type SP = Promise<{ view?: string }>;
export default async function UniversityPage({ searchParams }: { searchParams: SP }) {
  const session = await getSession();
  if (!session) redirect("/auth/signout");
  if (!session.isUniversityAdmin || !session.university) redirect("/dashboard");

  const { university, campuses, activeCampusId } = session;
  const names = campuses.map((c) => ({ id: c.id, name: c.name })), several = campuses.length > 1;
  const want = (await searchParams).view, view = want === "transfers" || want === "exams" ? want : "campuses";
  const supabase = await createClient();
  const { count: asked } = await supabase.from("transfer_request" as never).select("id", { count: "exact", head: true }).eq("status", "requested");
  const page = (side: React.ReactNode, body: React.ReactNode) => (
    <div>
      <PageHead title={university.name}>{side}</PageHead>
      <Tabs label={university.name} items={[{ href: "?view=campuses", label: "Campuses", active: view === "campuses" }, { href: "?view=transfers", label: "Transfers", active: view === "transfers", needs: asked ?? 0 }, { href: "?view=exams", label: "Exams", active: view === "exams" }]} />
      {body}
    </div>
  );

  if (view === "transfers") {
    const [{ data: treq }, { data: done }] = await Promise.all([
      supabase.from("transfer_request" as never).select("id, status, reason, order_no, created_at, decided_at, from_school, to_school, student_id, detail, receiving_ok, receiving_note").order("created_at", { ascending: false }).limit(50),
      supabase.from("student_transfer" as never).select("id, from_student, to_student, done_at, carried, not_carried, from_school, to_school, student_name, admission_no, cgpa_before, cgpa_after").order("done_at", { ascending: false }).limit(20),
    ]);
    // names of students at other campuses come through central administration's own view
    const reqs = (treq ?? []) as unknown as Omit<TransferRequestRow, "student">[], moved = (done ?? []) as unknown as TransferRow[];
    const { data: reqNames } = reqs.length ? await supabase.rpc("transfer_request_students" as never) : { data: [] };
    const nameOf = new Map(((reqNames ?? []) as unknown as { id: number; full_name: string; admission_no: string }[]).map((x) => [x.id, x]));
    const campus = (id: number) => campuses.find((c) => c.id === id)?.name ?? "";
    return page(several && <PanelButton label="Transfer a student"><TransferStudent campuses={names} /></PanelButton>, <>
      <TransferRequests rows={reqs.map((r) => ({ ...r, student: nameOf.get(r.id) ?? null }))} campuses={names} university={university.name} />
      {moved.length > 0 && <div className="mt-9"><Records label="Students moved" title="Students moved" columns={[{ label: "Student" }, { label: "From", width: "20%" }, { label: "To", width: "20%" }, { label: "Date", width: "14%" }, { label: "Results carried", align: "right", width: "15%" }]}
        rows={moved.map((m) => ({ id: m.id, name: m.student_name ?? "Student", cells: [<StudentName key="s" id={m.to_student ?? m.from_student} name={m.student_name ?? ""} />, campus(m.from_school), campus(m.to_school), day(m.done_at), m.carried],
          body: <Facts facts={[["Admission number", m.admission_no], ["From", campus(m.from_school)], ["To", campus(m.to_school)], ["Date", day(m.done_at)], ["Results carried", m.carried], ["Not carried", m.not_carried], ["CGPA", m.cgpa_before !== m.cgpa_after ? `${m.cgpa_before ?? "None"} before, ${m.cgpa_after ?? "none"} after` : m.cgpa_after]]} /> }))} /></div>}
    </>);
  }

  if (view === "exams") {
    // common_exams: the active campus's exams that were copied to other campuses
    const [{ data: ex }, { data: commonExams }] = await Promise.all([supabase.rpc("university_exam_overview" as never), supabase.rpc("common_exams" as never)]);
    const exams = (ex ?? []) as unknown as ExamRow[], sum = (k: "scripts_pending" | "revaluations_open" | "supplementary_waiting" | "malpractice_open") => exams.reduce((n, e) => n + e[k], 0);
    const common = ((commonExams ?? []) as unknown as { id: number; name: string; copies: number }[]).map((x) => ({ id: x.id, name: `${x.name} (${x.copies} campus${x.copies === 1 ? "" : "es"})` }));
    const waits = (n: number) => (n > 0 ? <span className="text-down">{n}</span> : "");
    return page(several && <PanelButton label="Common exam"><CommonExam campuses={names} /></PanelButton>, <>
      <Figures items={[{ title: "Scripts not decoded", value: sum("scripts_pending"), bad: sum("scripts_pending") > 0 }, { title: "Revaluations open", value: sum("revaluations_open"), bad: sum("revaluations_open") > 0 }, { title: "Supplementary waiting", value: sum("supplementary_waiting"), bad: sum("supplementary_waiting") > 0 }, { title: "Malpractice open", value: sum("malpractice_open"), bad: sum("malpractice_open") > 0 }]} />
      <Records art="no-exams" label="Exam cells" columns={[{ label: "Campus" }, { label: "Exams this year", align: "right", width: "14%" }, { label: "Results published", align: "right", width: "15%" }, { label: "Scripts not decoded", align: "right", width: "15%" }, { label: "Revaluations", align: "right", width: "12%" }, { label: "Supplementary", align: "right", width: "13%" }, { label: "Malpractice", align: "right", width: "11%" }]}
        none="No exams at any campus yet." rows={exams.map((e) => ({ id: e.campus_id, name: e.campus, cells: [e.campus, e.exams_this_year, e.results_published, waits(e.scripts_pending), waits(e.revaluations_open), waits(e.supplementary_waiting), waits(e.malpractice_open)] }))} />
      {activeCampusId ? <CentralValuation campusId={activeCampusId} exams={common} /> : null}
    </>);
  }

  const [{ data: uniStats }, { data: uniChart }] = await Promise.all([supabase.rpc("university_statistics" as never), supabase.rpc("university_org_chart" as never)]);
  const stats = (uniStats ?? []) as unknown as { campus: string; stats: { students: number; by_gender: Record<string, number>; by_category?: Record<string, number>; pwd?: number; staff: number; programmes: number; departments: number } }[];
  const female = (g: Record<string, number>) => Object.entries(g).filter(([k]) => ["f", "female"].includes(k.toLowerCase())).reduce((a, [, v]) => a + v, 0);
  const male = (g: Record<string, number>) => Object.entries(g).filter(([k]) => ["m", "male"].includes(k.toLowerCase())).reduce((a, [, v]) => a + v, 0);
  const of = new Map(stats.map((c) => [c.campus, c.stats])), chart = uniChart as unknown as UniChart | null;
  const total = (k: "students" | "staff") => campuses.reduce((n, c) => n + c[k], 0);
  return page(<>
    {chart && <PanelButton kind="secondary" label="Who holds which post"><UniversityChart chart={chart} /></PanelButton>}
    {several && <PanelButton kind="secondary" label="Copy courses to a campus"><CopyCatalogue campuses={names} /></PanelButton>}
  </>, campuses.length === 0 ? <Empty icon="campuses" title="No campuses yet" /> : <>
    <Figures items={[{ title: "Campuses", value: campuses.length }, { title: "Students", value: total("students").toLocaleString("en-IN") }, { title: "Staff", value: total("staff").toLocaleString("en-IN") }]} />
    {campuses.length > 1 && total("students") > 0 && <section className="mb-6 rounded-[8px] bg-panel p-5"><h2 className="mb-3 text-[16px] font-semibold">Students at each campus</h2><CampusStudents campuses={campuses.map((c) => { const g = of.get(c.name)?.by_gender ?? {}; return { key: String(c.id), label: c.name, all: c.students, female: female(g), male: male(g) }; })} /></section>}
    <Records label="Campuses" right={stats.length > 0 && <CsvButton filename={`${university.name} campus statistics.csv`} label="Download counts for NAAC and AISHE" headers={["Campus", "Students", "Female", "SC", "ST", "OBC", "EWS", "PwD", "Teaching staff", "Programmes", "Departments"]}
      rows={stats.map((c) => [c.campus, c.stats.students, female(c.stats.by_gender), c.stats.by_category?.sc ?? 0, c.stats.by_category?.st ?? 0, c.stats.by_category?.obc ?? 0, c.stats.by_category?.ews ?? 0, c.stats.pwd ?? 0, c.stats.staff, c.stats.programmes, c.stats.departments])} />}
      columns={[{ label: "Campus" }, { label: "Students", align: "right", width: "14%" }, { label: "Staff", align: "right", width: "12%" }, { label: "Programmes", align: "right", width: "13%" }, { label: "Departments", align: "right", width: "13%" }, { label: "State", width: "16%" }]}
      rows={campuses.map((c) => { const st = of.get(c.name), now = c.id === activeCampusId; return { id: c.id, name: c.name, cells: [c.name, c.students.toLocaleString("en-IN"), c.staff.toLocaleString("en-IN"), st?.programmes ?? "", st?.departments ?? "", now ? "Open now" : c.status !== "active" ? <span key="s" className="capitalize">{c.status}</span> : ""],
        body: <Facts facts={[["Students", c.students], ["Female", st && female(st.by_gender)], ["Teaching staff", c.staff], ["Programmes", st?.programmes], ["Departments", st?.departments], ["State", c.status !== "active" ? c.status : null]]} />,
        foot: now ? undefined : <form action={switchCampus}><input type="hidden" name="campusId" value={c.id} /><Btn type="submit" kind="primary">Open this campus</Btn></form> }; })} />
  </>);
}
