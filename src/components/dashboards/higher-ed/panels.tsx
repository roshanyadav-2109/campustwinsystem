// Home parts for college and university positions. Each is one database call (migration 0251) and streams in on its own: a row of
// at most four figures that open their lists, then one table or graph where the figures need it.
import { StaffName, StudentFace, StudentName } from "@/ui/student-name";
import { Facts, PanelButton, Records } from "@/components/student/record-list";
import { BarList, Btn } from "@/ui/parts";
import { Bar, Icon } from "@/ui/kit";
import { getSession } from "@/lib/session";
import { roleCanOpen } from "@/lib/access";
import { Figures, Lines, Plain, Row, Section, Tile, Wait, num, pct, rupees, type Line } from "@/components/lead/parts";
import {
  getAffairsSummary, getDepartmentDetail, getDepartmentSummary, getFinanceSummary, getHeadSummary,
  getMentees, getRegistrarSummary, getWardenSummary,
} from "@/components/dashboards/higher-ed/data";
import { MenteeNote } from "@/components/dashboards/higher-ed/mentee-note";

const D = "/dashboard";
const OVER = 24; // periods a week
const of = (done: number, all: number) => `${num(done)}/${num(all)}`;
const r = "text-right tabular-nums";
export const PanelSkeleton = () => <Wait />;
/** A red mark before a figure someone should look at. */
const Flag = ({ on, children }: { on: boolean; children: React.ReactNode }) => (on ? <span className="kc-word"><Icon name="warning-circle" size={18} />{children}</span> : <>{children}</>);

// ---------------------------------------------------------------- head of the institution
// The head follows the exam cell's progress here and opens published results (1004: exam-cell work is the exam cell's own).
export async function headAttentionLines(schoolId: number, money: boolean): Promise<Line[] | null> {
  const s = await getHeadSummary(schoolId);
  if (!s) return null;
  return [
    { key: "short", label: `Students below ${s.attendance_minimum}% attendance`, n: s.departments.reduce((a, d) => a + d.short, 0), bad: true, href: `${D}/lectures` },
    { key: "over", label: `Teachers with more than ${OVER} periods a week`, n: s.overloaded, bad: true, href: `${D}/workload` },
    { key: "fees", label: "Fees overdue", n: money && (s.fees?.overdue ?? 0) > 0 ? rupees(s.fees?.overdue) : null, bad: true, href: `${D}/fees` },
  ];
}
export async function HeadAttention({ schoolId, money }: { schoolId: number; money: boolean }) {
  const items = await headAttentionLines(schoolId, money);
  if (!items) return <Plain>Couldn&apos;t load this. Refresh to try again.</Plain>;
  return <Lines none="You're all caught up" items={items} />;
}
// all departments together, each counted by its students
const headAttendance = (ds: { students: number; attendance: number | null }[]) => {
  const on = ds.filter((d) => d.attendance != null && d.students > 0), all = on.reduce((a, d) => a + d.students, 0);
  return all ? Math.round((10 * on.reduce((a, d) => a + d.students * Number(d.attendance), 0)) / all) / 10 : null;
};
/** part: a phone shows the figures and keeps the lists folded. */
export async function HeadPanel({ schoolId, money, part, view: View = Figures }: { view?: typeof Figures; schoolId: number; money: boolean; part?: "figures" | "lists" }) {
  const s = await getHeadSummary(schoolId);
  if (!s) return null;
  const fees = money ? s.fees : null, paid = fees && fees.billed > 0 ? Math.round((100 * fees.collected) / fees.billed) : null;
  const x = s.exam;
  return (
    <>
      {part !== "lists" && <View items={[
        { title: "Students", value: num(s.departments.reduce((a, d) => a + d.students, 0)), href: `${D}/students` },
        !money && { title: "Attendance", value: pct(headAttendance(s.departments)) ?? "Not marked yet", bad: (headAttendance(s.departments) ?? 100) < s.attendance_minimum, min: s.attendance_minimum, href: `${D}/lectures` },
        !money && !part && { title: `Below ${s.attendance_minimum}% attendance`, value: num(s.departments.reduce((a, d) => a + d.short, 0)), href: `${D}/lectures` },
        money && { title: "Fees collected this month", value: rupees(s.collected_month), href: `${D}/fees` },
        paid != null && { title: "Fees paid of what is billed", value: `${paid}%`, word: `${rupees(fees!.collected)}/${rupees(fees!.billed)}`, href: `${D}/fees`, graph: <Bar pct={paid} label={`${paid}% paid`} /> },
      ]} />}
      {part !== "figures" && <>
      <Section title="Departments">
        {s.departments.length === 0 ? <Plain>No departments set up yet</Plain> : (
          <div className="overflow-x-auto"><table className="w-full text-left">
            <thead><tr><th>Department</th><th className="text-right">Students</th><th className="text-right">Students per teacher</th><th>Attendance</th><th className="text-right">Below minimum</th><th className="text-right">Passed</th></tr></thead>
            <tbody>{s.departments.map((d) => (
              <tr key={d.id}><th scope="row">{d.name}</th><td className={r}>{num(d.students)}</td><td className={r}>{d.faculty ? Math.round(d.students / d.faculty) : "No teachers"}</td>
                <td><Share value={d.attendance} minimum={s.attendance_minimum} /></td><td className={r}>{num(d.short)}</td><td className={r}>{pct(d.pass_pct) ?? "No results"}</td></tr>))}</tbody>
          </table></div>
        )}
      </Section>
      <Section title={x ? `Exams, ${x.session}` : "Exams"} right={<Btn size={28} href={`${D}/results`}>Results</Btn>}>
        {!x ? <Plain art="no-exams">No exam session this year.</Plain> : (
          <div className="overflow-x-auto"><table className="w-full text-left">
            <thead><tr><th>Registered</th><th>Hall tickets</th><th>Papers ready</th><th>Papers held</th><th>Answer scripts marked</th><th>Results</th></tr></thead>
            <tbody><tr><td className="tabular-nums">{num(x.registrations)}</td><td className="tabular-nums">{num(x.admit_cards)}</td><td className="tabular-nums">{of(x.papers_ready, x.papers)}</td><td className="tabular-nums">{of(x.papers_held, x.papers)}</td>
              <td className="tabular-nums">{of(x.scripts_marked, x.scripts)}</td><td>{x.published ? "Published" : "Not published yet"}</td></tr></tbody>
          </table></div>
        )}
      </Section>
      </>}
    </>
  );
}
function Share({ value, minimum }: { value: number | null; minimum: number }) {
  if (value == null) return <>Not marked</>;
  return <span className="flex items-center gap-3"><span className="w-12 tabular-nums">{pct(value)}</span><Bar pct={value} mark={minimum} bad={value < minimum} label={`${pct(value)}, minimum ${minimum}%`} width={120} /></span>;
}

// ---------------------------------------------------------------- registrar
export async function RegistrarPanel() {
  const [s, me] = await Promise.all([getRegistrarSummary(), getSession()]);
  if (!s) return null;
  // transcripts are the exam cell's work in colleges: the figure shows only to someone who can open the list
  const transcripts = !!me && roleCanOpen(me.navRole, `${D}/transcripts`, me.school.modules, me.school.edition, me.accessTypes);
  return (
    <Figures title="Requests and records" items={[
      { title: "Letters to issue", value: num(s.letters_pending), bad: s.letters_pending > 0, href: `${D}/fees` },
      ...(transcripts ? [{ title: "Transcripts asked for", value: num(s.transcripts_pending), bad: s.transcripts_pending > 0, href: `${D}/transcripts` }] : []),
      { title: "Transfers", value: num(s.transfers_out + s.transfers_in), word: `${num(s.transfers_out)} out, ${num(s.transfers_in)} in`, href: `${D}/students` },
      { title: "Certificates this month", value: num(s.certificates_month), href: `${D}/students` },
    ]} />
  );
}

// ---------------------------------------------------------------- finance officer
export async function FinancePanel() {
  const s = await getFinanceSummary();
  if (!s) return null;
  return (
    <>
      <Figures title="Fee collection" right={<Btn size={28} href={`${D}/fees`}>Fees</Btn>} items={[
        { title: "Collected today", value: rupees(s.today) }, { title: "Collected this month", value: rupees(s.month) }, { title: "Refunds this month", value: rupees(s.refunds_month) },
        { title: "Students with overdue fees", value: num(s.overdue_students), bad: s.overdue_students > 0 },
      ]} />
      <Row>
        <Tile title="Overdue, by how late" size="c7"><BarList label="Overdue fees by how late" empty="Nothing overdue" format={rupees} items={[
          { key: "30", label: "Up to 30 days", value: Number(s.ageing.d30) }, { key: "60", label: "31 to 60 days", value: Number(s.ageing.d60) }, { key: "90", label: "61 to 90 days", value: Number(s.ageing.d90) }, { key: "more", label: "Over 90 days", value: Number(s.ageing.over90) }]} /></Tile>
        <Tile title="Letters and concessions" size="c5"><Lines none="No letters waiting and no concessions this year" items={[{ key: "l", label: "Fee letters waiting", n: s.letters_pending }, { key: "c", label: "Concessions this year", n: s.concessions }]} /></Tile>
      </Row>
    </>
  );
}

// ---------------------------------------------------------------- controller of examinations
export { CoePanel } from "@/components/exams/coe-panel";

// ---------------------------------------------------------------- dean of students
export async function AffairsPanel() {
  const s = await getAffairsSummary();
  if (!s) return null;
  return (
    <>
      <Figures title="Student affairs" items={[
        { title: "Hostel beds taken", value: num(s.occupied), word: `/${num(s.beds)}`, href: `${D}/hostel`, graph: s.beds > 0 && <Bar pct={(100 * s.occupied) / s.beds} label={`${of(s.occupied, s.beds)} beds taken`} /> },
        { title: "Out of the hostel now", value: num(s.out_now), word: s.late ? `${num(s.late)} late back` : undefined, bad: s.late > 0, href: `${D}/hostel` },
        { title: "Outing requests waiting", value: num(s.passes_pending), href: `${D}/hostel` },
        { title: "TALK posts reported", value: num(s.talk_flags), bad: s.talk_flags > 0, href: `${D}/talk` },
      ]} />
      <Row><Tile title="Student requests waiting"><Lines none="Nothing is waiting" items={[
        { key: "c", label: "Attendance corrections", n: s.corrections_pending }, { key: "r", label: "Attendance relaxations", n: s.relaxations_pending },
        { key: "l", label: "Letters (bonafide, fee)", n: s.letters_pending }, { key: "t", label: "Transcripts", n: s.transcripts_pending }]} /></Tile></Row>
    </>
  );
}

// ---------------------------------------------------------------- warden
export async function WardenPanel() {
  const rows = await getWardenSummary();
  if (!rows || rows.length === 0) return null;
  return (
    <Section title="Your hostels" right={<Btn size={28} href={`${D}/hostel`}>Hostel</Btn>}>
      <div className="overflow-x-auto"><table className="w-full text-left">
        <thead><tr><th>Hostel</th><th>Beds taken</th><th>Out now</th><th>Requests waiting</th><th>Late back</th></tr></thead>
        <tbody>{rows.map((h) => <tr key={h.hostel} className="tabular-nums"><th scope="row">{h.hostel}</th><td>{of(h.occupied, h.beds)}</td><td>{num(h.out_now)}</td><td>{num(h.pending)}</td><td><Flag on={h.late.length > 0}>{h.late.length ? h.late.map((x, i) => <span key={i} className="mr-3 inline-block whitespace-nowrap"><StudentFace id={x.student_id} name={x.name} size={24} /> {x.name}</span>) : "Nobody"}</Flag></td></tr>)}</tbody>
      </table></div>
    </Section>
  );
}

// ---------------------------------------------------------------- HoD, dean, programme coordinator: their area
export async function departmentAttentionLines(): Promise<Line[]> {
  const [s, d] = await Promise.all([getDepartmentSummary(), getDepartmentDetail()]);
  return [
    { key: "short", label: `Students below ${d?.minimum ?? s?.attendance_minimum ?? 75}% attendance`, n: d?.short_total, bad: true, href: `${D}/lectures` },
    { key: "over", label: `Teachers with more than ${OVER} periods a week`, n: s?.faculty.filter((f) => f.periods > OVER).length, bad: true, href: "#faculty" },
    { key: "scripts", label: "Answer scripts still to mark", n: s?.scripts_pending, href: "#faculty" },
  ];
}
export async function DepartmentAttention() {
  return <Lines none="You're all caught up" items={await departmentAttentionLines()} />;
}

// How the area is doing, and who is below the attendance minimum (1012).
export async function DepartmentDetail({ part, view: View = Figures }: { view?: typeof Figures; part?: "figures" | "lists" }) {
  const d = await getDepartmentDetail();
  if (!d) return null;
  // the figures come sorted as words, so 100% can stand before 90%: sort them as numbers
  const res = d.results && { ...d.results, weakest: [...d.results.weakest].sort((a, b) => Number(a.pass_pct ?? 101) - Number(b.pass_pct ?? 101)) }, weak = res?.weakest[0];
  return (
    <>
      {part !== "lists" && <View items={[
        { title: "Average attendance", value: pct(d.average) ?? "Not marked yet", bad: d.average != null && d.average < d.minimum, min: d.minimum, word: d.average != null ? `${num(d.students)} students` : undefined, href: `${D}/lectures`,
          graph: d.average != null && <Bar pct={d.average} mark={d.minimum} bad={d.average < d.minimum} label={`${pct(d.average)}, minimum ${d.minimum}%`} /> },
        { title: "Passed, latest results", value: pct(res?.pass_pct) ?? "Results aren't out yet", word: res ? `${of(res.passed, res.appeared)} papers` : undefined, href: `${D}/results`, graph: res?.pass_pct != null && <Bar pct={res.pass_pct} label={`${pct(res.pass_pct)} passed`} /> },
        weak && { title: "Lowest pass rate", value: pct(weak.pass_pct) ?? "", word: weak.label, href: `${D}/results`, graph: res!.weakest.length > 1 && <ul className="text-[12px] leading-4">{res!.weakest.slice(1).map((w) => <li key={w.label} className="flex justify-between gap-3"><span className="truncate" title={w.label}>{w.label}</span><span className="tabular-nums">{pct(w.pass_pct)}</span></li>)}</ul> },
      ]} />}
      {part !== "figures" && d.short.length > 0 && (
        <div className="mb-9">
          <Records label={`Students below ${d.minimum}% attendance`} title={`Students below ${d.minimum}% attendance`} size={6}
            right={d.short_total > d.short.length && <Btn size={28} href={`${D}/lectures`}>See all {num(d.short_total)}</Btn>}
            columns={[{ label: "Student" }, { label: "Roll number", width: "24%" }, { label: "Section", width: "24%" }, { label: "Attendance", width: "130px", align: "right" }]}
            rows={d.short.map((x) => ({ id: x.id, name: x.name, href: `${D}/progress?studentId=${x.id}`, cells: [<StudentName key="n" id={x.id} name={x.name} />, x.roll ?? "", x.section ?? "", pct(x.pct)] }))} />
        </div>
      )}
    </>
  );
}

export async function DepartmentNumbers({ dean, sections = [] }: { dean: boolean; sections?: string[] }) {
  const [s, d] = await Promise.all([getDepartmentSummary(), getDepartmentDetail()]);
  if (!s && !d) return null;
  const min = s?.attendance_minimum ?? 75;
  const departments = dean ? (s?.departments ?? []) : [];
  // what each teacher teaches is a second read, joined by name; two teachers of one name are not told apart
  const taught = new Map<string, string[]>();
  const twice = new Set<string>();
  for (const t of d?.teaching ?? []) { if (taught.has(t.teacher)) twice.add(t.teacher); taught.set(t.teacher, t.items.map((i) => `${i.subject}${i.section ? ` (${i.section})` : ""}`)); }
  const idOf = new Map((d?.teaching ?? []).map((t) => [t.teacher, t.teacher_id]));
  const faceOf = (name: string) => (twice.has(name) ? null : idOf.get(name));
  const names = new Set((s?.faculty ?? []).map((f) => f.name));
  const teaches = (name: string) => (twice.has(name) ? "Two teachers have this name" : (taught.get(name) ?? []).join(", "));
  const faculty = [...(s?.faculty ?? []).map((f) => ({ name: f.name, periods: f.periods as number | null, pass: f.pass_pct, scripts: f.scripts_pending as number | null })),
    ...[...taught.keys()].filter((n) => !names.has(n)).map((name) => ({ name, periods: null, pass: null, scripts: null }))];
  return (
    <>
      {departments.length > 1 && <Row><Tile title="Attendance by department"><BarList label="Attendance this semester by department" max={100}
        items={departments.map((x) => ({ key: x.name, label: x.name, value: x.attendance ?? 0, text: pct(x.attendance) ?? "Not marked", color: x.attendance != null && x.attendance < min ? "var(--k-alert)" : undefined }))} /></Tile></Row>}
      <div className="mb-9">
        <Records label="Courses" title="Courses" size={8} none="No courses this semester yet"
          right={sections.length > 0 && <PanelButton kind="secondary" size={28} label="Sections" title="Your sections"><ul className="space-y-2">{sections.map((x) => <li key={x}>{x}</li>)}</ul></PanelButton>}
          columns={[{ label: "Course" }, { label: "Attendance", width: "14%", align: "right" }, { label: "Below minimum", width: "14%", align: "right" }, { label: "Passed", width: "14%", align: "right" }, { label: "Syllabus covered", width: "15%", align: "right" }]}
          rows={(s?.courses ?? []).map((c, i) => ({ id: i, name: c.label, cells: [c.label, c.attendance != null ? <Flag key="a" on={c.attendance < min}>{pct(c.attendance)}</Flag> : "Not marked", num(c.short), pct(c.pass_pct) ?? "No results", pct(c.coverage) ?? "Not logged"] }))} />
      </div>
      <div className="mb-9" id="faculty">
        <Records art="no-staff" label="Teachers" title="Teachers" size={8} none="No teachers allotted yet" right={<Btn size={28} href={`${D}/workload`}>Workload</Btn>}
          columns={[{ label: "Teacher", width: "22%" }, { label: "Teaches", wide: true }, { label: "Periods a week", width: "13%", align: "right" }, { label: "Passed", width: "11%", align: "right" }, { label: "Scripts to mark", width: "13%", align: "right" }]}
          rows={faculty.map((f, i) => ({ id: i, name: f.name, cells: [<StaffName key="n" id={faceOf(f.name)} name={f.name} />, <span key="t" className="line-clamp-2" title={teaches(f.name)}>{teaches(f.name)}</span>, f.periods == null ? "" : <Flag key="p" on={f.periods > OVER}>{f.periods}</Flag>, pct(f.pass) ?? "No results", f.scripts == null ? "" : num(f.scripts)],
            body: <Facts facts={[["Teaches", <span key="t" className="block whitespace-pre-line">{twice.has(f.name) ? "Two teachers have this name" : (taught.get(f.name) ?? []).join("\n")}</span>], ["Periods a week", f.periods == null ? null : f.periods > OVER ? `${f.periods}, more than ${OVER}` : String(f.periods)], ["Passed", pct(f.pass)], ["Scripts to mark", f.scripts == null ? null : num(f.scripts)]]} /> }))} />
      </div>
    </>
  );
}

// ---------------------------------------------------------------- mentor
export async function MenteesPanel() {
  const rows = await getMentees();
  if (!rows || rows.length === 0) return null;
  return (
    <div className="mb-9">
      <Records label="My mentees" title="My mentees" size={8}
        columns={[{ label: "Student" }, { label: "Attendance", width: "12%", align: "right" }, { label: "Backlogs", width: "11%", align: "right" }, { label: "CGPA", width: "10%", align: "right" }, { label: "Fees overdue", width: "13%", align: "right" }, { label: "Last note", width: "28%", wide: true }]}
        rows={rows.map((m) => {
          const cg = m.cgpa.map((c) => Number(c).toFixed(2));
          return { id: m.id, name: m.name, cells: [<StudentName key="s" id={m.id} name={m.name} />, pct(m.attendance) ?? "", m.backlogs ?? "", cg.at(-1) ?? "", m.dues > 0 ? rupees(m.dues) : "", <span key="n" className="line-clamp-1">{m.last_note?.note ?? "No notes yet"}</span>],
            body: <div className="space-y-6"><Facts facts={[["Admission number", m.admission_no], ["Attendance", pct(m.attendance)], ["Backlogs", m.backlogs == null ? null : String(m.backlogs)], ["CGPA by semester", cg.join(", ")], ["Fees overdue", m.dues > 0 ? rupees(m.dues) : null], ["Last note", m.last_note?.note]]} /><MenteeNote studentId={m.id} /></div> };
        })} />
    </div>
  );
}

// ---------------------------------------------------------------- librarian
// Books out, overdue, issued and returned today, holds waiting (row rules give the librarian the library).
export async function LibrarianPanel() {
  const { createClient } = await import("@/lib/supabase/server");
  const supabase = await createClient();
  const { todayIST } = await import("@/components/fees/shared");
  const today = todayIST();
  const head = { count: "exact" as const, head: true };
  const [out, overdue, issued, returned, holds] = await Promise.all([
    supabase.schema("ops").from("library_issue" as never).select("id", head).is("returned_on", null),
    supabase.schema("ops").from("library_issue" as never).select("id", head).is("returned_on", null).lt("due_on", today),
    supabase.schema("ops").from("library_issue" as never).select("id", head).eq("issued_on", today),
    supabase.schema("ops").from("library_issue" as never).select("id", head).eq("returned_on", today),
    supabase.schema("ops").from("library_hold" as never).select("id", head).in("status", ["waiting", "ready"]),
  ]);
  const href = `${D}/library`;
  return (
    <Figures title="Library today" right={<Btn size={28} href={href}>Issue or return a book</Btn>} items={[
      { title: "Books out now", value: num(out.count), href }, { title: "Overdue", value: num(overdue.count), bad: (overdue.count ?? 0) > 0, href },
      { title: "Issued today", value: num(issued.count), word: `${num(returned.count)} returned`, href }, { title: "Holds waiting", value: num(holds.count), href },
    ]} />
  );
}
