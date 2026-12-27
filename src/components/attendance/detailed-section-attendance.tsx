import { StudentName } from "@/ui/student-name";
import { getDashT } from "@/i18n/server";
import { AttendanceMark, Bar } from "@/ui/kit";
import { Records, type RecordRow } from "@/components/student/record-list";
import { Figures, num, pct } from "@/components/lead/parts";

type Detail = Awaited<ReturnType<typeof import("@/lib/data/attendance").getSectionAttendanceRange>>;
const NEED = 75;

// One section, opened from the overview: who was there on the day, or everyone's share of the month (the lowest first).
export async function DetailedSectionAttendance({ students, period }: { students: Detail; period: "day" | "month" }) {
  const { t } = await getDashT();
  const day = period === "day", marked = students.filter((s) => s.total > 0);
  const here = day ? marked.filter((s) => s.present > 0).length : marked.reduce((n, s) => n + s.present, 0);
  const all = day ? marked.length : marked.reduce((n, s) => n + s.total, 0);
  const share = all ? (here / all) * 100 : null, low = marked.filter((s) => s.pct != null && s.pct < NEED).length;
  const order = day ? students : [...students].sort((a, b) => (a.pct ?? 101) - (b.pct ?? 101));
  const rows = order.map((s): RecordRow => {
    const bad = s.pct != null && s.pct < NEED, state = !s.total ? "open" : day ? (s.present > 0 ? "present" : "absent") : bad ? "low" : "fine";
    return {
      id: s.id, name: s.name, tags: { state },
      cells: day
        ? [<StudentName key="n" id={s.id} name={s.name} />, s.roll ?? "", s.total ? <AttendanceMark key="a" status={s.present > 0 ? "present" : "absent"} /> : "Not marked"]
        : [<StudentName key="n" id={s.id} name={s.name} />, s.roll ?? "", s.pct == null ? "Not marked" : <span key="p" className="inline-flex items-center gap-3"><Bar pct={s.pct} mark={NEED} bad={bad} width={150} label={`${pct(s.pct)}, ${NEED}% needed`} /><b className={`tabular-nums ${bad ? "text-[var(--k-alert)]" : ""}`}>{pct(s.pct)}</b></span>, s.total ? `${s.present}/${s.total}` : ""],
    };
  });
  return (
    <>
      {marked.length > 0 && <Figures items={day
        ? [{ title: t("attendance.present"), value: num(here), word: `/${num(students.length)}` }, { title: t("attendance.absent"), value: num(all - here), bad: all > here }, students.length > marked.length && { title: "Not marked", value: num(students.length - marked.length) }]
        : [{ title: t("attendance.percent"), value: pct(share), bad: share != null && share < NEED, graph: <Bar pct={share ?? 0} mark={NEED} bad={share != null && share < NEED} label={`${pct(share)} attended, ${NEED}% needed`} /> }, { title: "Days attended", value: num(here), word: `/${num(all)}` }, { title: `Below ${NEED}%`, value: num(low), bad: low > 0, word: `/${num(marked.length)}` }]} />}
      <Records art="no-students" label={t("common.students")} size={80} none="No students in this section" search="Find a student"
        columns={[{ label: "Student", width: day ? "46%" : "32%" }, { label: "Roll", width: "12%" }, { label: "Attendance" }, ...(day ? [] : [{ label: "Days attended", wide: true }])]}
        filters={[{ key: "state", label: "Show", options: [{ value: "", label: "Everyone" }, ...(day ? [{ value: "absent", label: "Absent" }, { value: "present", label: "Present" }] : [{ value: "low", label: `Below ${NEED}%` }]), ...(marked.length < students.length ? [{ value: "open", label: "Not marked" }] : [])] }]}
        rows={rows} />
    </>
  );
}
