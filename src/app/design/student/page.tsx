// Design page: the student home with sample data, for designing without the live backend (owner, 5 Dec: "don't show
// live data, load sample data so changes show without refetching"). Local development only: 404 in production.
// No sign-in, no database reads. Open /design/student?kind=school or ?kind=college.
import { notFound } from "next/navigation";
import Link from "@/components/ui/hover-link";
import { I18nProvider } from "@/i18n/provider";
import { getT } from "@/i18n/server";
import { AppShell } from "@/components/app-shell";
import { StudentHomeFrame, MeView, DayView, ComingUpView, MarksTop, NextExamView, LibraryView, studentInsights, type Period, type Standing } from "@/components/dashboards/student-home-views";
import { FamilySummary, DaysCard, MarksCard } from "@/components/dashboards/family-parts";
import { NoticesCard } from "@/components/dashboards/family-notices";
import { TransportCard } from "@/components/transport/transport-card";
import { busLabels, type FamilyExtras, type DayStatus } from "@/components/dashboards/family-data";
import type { RideSummary } from "@/lib/data/transport";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysFrom = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };

// ---------------------------------------------------------------- sample data (made up)
function sample(he: boolean) {
  const subjects = he
    ? [["Data Structures", "CS201", 84], ["Discrete Maths", "MA202", 71], ["Digital Logic", "EC203", 88], ["Operating Systems", "CS204", 79], ["Economics", "HS205", 92]]
    : [["English", "ENG", 92], ["Hindi", "HIN", 96], ["IT", "IT", 89], ["Mathematics", "MATH", 79], ["Science", "SCI", 94], ["Social Science", "SST", 77]];
  const marks = subjects.map(([subject, code, pct]) => ({ key: String(code), subject: String(subject), code: String(code), pct: Number(pct) }));
  const avg = Math.round(marks.reduce((a, m) => a + m.pct, 0) / marks.length);
  // 30 school days: mostly present, two absences, a late, two holidays
  const days = Array.from({ length: 30 }, (_, k) => {
    const status: DayStatus = k === 4 || k === 22 ? "absent" : k === 13 ? "late" : k === 9 || k === 18 ? "holiday" : "present";
    return { date: daysFrom(k - 30), status };
  });
  const x: FamilyExtras = {
    attPct: 87, attPresent: 79, attTotal: 91, days,
    exam: he ? "Mid-semester examination" : "Final Examination", marks, avg, band: he ? null : "A2",
    prevExam: he ? "Quiz 2" : "Monthly Test, January", prevAvg: avg + 3,
  };
  const standing: Standing = he
    ? { studentAvg: avg, sectionRank: 12, sectionSize: 62, classRank: 41, classSize: 240 }
    : { studentAvg: 87.9, sectionRank: 6, sectionSize: 35, classRank: 18, classSize: 174 };
  const periods: Period[] = he
    ? [{ period: 1, label: "1", start: "09:00", end: "10:00", subject: "Data Structures", room: "LH-2" }, { period: 2, label: "2", start: "10:00", end: "11:00", subject: "Discrete Maths", room: "LH-4" },
       { period: 3, label: "3", start: "11:15", end: "12:15", subject: "Digital Logic", room: "Lab 3" }, { period: 4, label: "4", start: "13:30", end: "15:30", subject: "OS Lab", room: "Lab 1" }]
    : [{ period: 1, label: "1", start: "08:00", end: "08:40", subject: "English", room: "IX-C" }, { period: 2, label: "2", start: "08:40", end: "09:20", subject: "Hindi", room: "IX-C" },
       { period: 3, label: "3", start: "09:20", end: "10:00", subject: "Mathematics", room: "IX-C" }, { period: 4, label: "4", start: "10:15", end: "10:55", subject: "Science", room: "Lab" },
       { period: 5, label: "5", start: "10:55", end: "11:35", subject: "Social Science", room: "IX-C" }, { period: 6, label: "6", start: "11:35", end: "12:15", subject: "IT", room: "Computer lab" }];
  const homework = he
    ? [{ title: "Linked list assignment", subject: "Data Structures", due: daysFrom(2) }, { title: "Problem set 4", subject: "Discrete Maths", due: daysFrom(4) }]
    : [{ title: "Chapter 5 exercises", subject: "Mathematics", due: daysFrom(1) }, { title: "Essay on monsoon", subject: "English", due: daysFrom(3) }];
  const coming = [
    ...homework.map((h, k) => ({ key: `h${k}`, date: h.due, title: h.title, kind: `${he ? "Assignment" : "Homework"}, ${h.subject}`, href: "/dashboard/homework" })),
    { key: "t1", date: daysFrom(5), title: he ? "Quiz 3: Graphs" : "Science unit test", kind: "Online test", href: "/dashboard/tests" },
    { key: "e1", date: daysFrom(8), title: he ? "Tech fest" : "Annual Sports Day", kind: "Event", href: "/dashboard/calendar" },
  ].sort((a, b) => a.date.localeCompare(b.date));
  const notices = [
    { id: 1, by: he ? { name: "Prof. Ramesh Iyer", position: "Dean of Academics" } : { name: "Dr. Sudeshna Banerjee", position: "Principal" }, title: he ? "Course registration for next semester opens Monday" : "School reopens on Monday at 8 am", date: daysFrom(-2), imageUrl: null,
      body: he ? "Registration for the even semester opens on Monday at 10 am and closes on Friday at 5 pm. Pick your electives in Courses, check the timetable clash report, and get your mentor's approval before you submit. The full rules and the elective list are attached."
        : "School reopens on Monday. The first bell is at 8 am; buses run on the usual routes from 6:35 am. Please bring the signed consent form for the science trip. The revised timetable and the form are attached,.",
      files: [
        { kind: "pdf", name: he ? "Registration rules, even semester.pdf" : "Revised timetable, December.pdf", url: "#", size: "312 KB" },
        { kind: "gslide", name: he ? "Electives overview (Google Slides)" : "Trip plan (Google Slides)", url: "#" },
        { kind: "word", name: he ? "Elective list.docx" : "Science trip consent form.docx", url: "#", size: "48 KB" },
        { kind: "image", name: "Notice picture", url: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcSwtl-P0Z4XgPoAY_7an0KJFSlYDZt_A_P4JNPLExCdXU-mEs7bIgr6Cx0&s=10" }, // owner-supplied sample picture
        { kind: "link", name: he ? "Elective preferences form" : "Transport routes and timings", url: "https://forms.example.org/routes", site: "forms.example.org" },
      ] },
    { id: 2, by: he ? { name: "Ms. Kavita Rao", position: "Controller of Examinations" } : { name: "Mr. Arjun Mehta", position: "Sports Coordinator" }, title: he ? "Hall tickets for mid-semester exams are out" : "Annual Sports Day on 20 December", body: he ? "Download your hall ticket from Exam timetable. Carry it with your college ID to every paper; you will not be let in without both." : "Sports Day is on 20 December from 8 am. Houses report by 7:30 am in sports uniform. Parents are welcome from 10 am for the finals and prize giving.", date: daysFrom(-6), imageUrl: null,
      files: [{ kind: "excel", name: "Events and houses.xlsx", url: "#", size: "22 KB" }, { kind: "gsheet", name: "House points (Google Sheets)", url: "#" }] },
    { id: 3, by: { name: he ? "Mr. Sanjay Gupta" : "Ms. Ritu Malhotra" }, title: he ? "Library open till 10 pm during exams" : "Half-Yearly Examination Schedule", body: he ? "The central library stays open until 10 pm from Monday to Saturday during the exam weeks." : "The half-yearly exams begin on 2 December. The full schedule and the syllabus for each subject are attached.", date: daysFrom(-40), imageUrl: null,
      files: [{ kind: "pdf", name: "Schedule.pdf", url: "#", size: "120 KB" }, { kind: "pdf", name: "Syllabus.pdf", url: "#", size: "640 KB" }, { kind: "word", name: "Seating plan.docx", url: "#" }, { kind: "excel", name: "Rooms.xlsx", url: "#" }, { kind: "link", name: "Exam rules", url: "https://example.org/rules" }] },
    { id: 4, title: he ? "Placement talk by alumni on Friday" : "Periodic Test 1 Schedule", body: "", date: daysFrom(-60), imageUrl: null },
  ];
  const ride: RideSummary = {
    studentId: 1, studentName: "Adrija Sarkar", busId: null, busCode: "BUS-03", routeCode: "R3", routeName: he ? "Campus shuttle" : "Navrangpura to Naranpura",
    stopId: 1, stopName: "Paldi Char Rasta", schedAm: "06:35", schedPm: "13:10", isRunning: false, etaSeconds: null,
    nextStopId: null, nextStopName: null, stopsRemaining: null, updatedAt: null,
  };
  return { x, standing, periods, homework, coming, notices, ride };
}

export default async function DesignStudent({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const he = (await searchParams).kind === "college";
  const edition = he ? "college" : "school";
  const { x, standing, periods, homework, coming, notices, ride } = sample(he);
  const { t } = await getT(edition);
  const insights = studentInsights({ x, minimum: 75, standing, homework, tests: [{ title: he ? "Quiz 3: Graphs" : "Science unit test", date: daysFrom(5) }] });
  return (
    <I18nProvider locale="en" edition={edition}>
      <AppShell name="Adrija Sarkar" role="student" roleLabel="Student" edition={edition}
        brand={{ name: he ? "Meridian College of Engineering" : "Demo School", place: null, logo: null, monogram: null }}>
        {/* design-time switch between the two homes */}
        <div className="mb-4 flex items-center gap-2 text-[13px]">
          <span className="text-[var(--ct-muted)]">Design preview, sample data:</span>
          <span className="ct-frame-switch">
            <Link href="/design/student?kind=school" aria-pressed={!he}>School</Link>
            <Link href="/design/student?kind=college" aria-pressed={he}>College</Link>
          </span>
        </div>
        <StudentHomeFrame he={he}
          me={<MeView name="Adrija Sarkar" he={he} classSection={he ? "B.Tech CSE 2025, Sec A" : "IX-C"} roll={he ? "25SCS1003001150" : 3}
            admissionNo={he ? "MCE/2025/0342" : "KV241016"} phone="98765 43210" address="14, Lake View Road, Salt Lake Sector II, Kolkata, West Bengal, 700091"
            verify="https://verify.campustwin.org/verify/sample" />}
          day={<DayView periods={periods} t="09:35" dayName="Monday" />}
          summary={<FamilySummary today={iso(new Date())} attPct={x.attPct} attPresent={x.attPresent} attTotal={x.attTotal} attHref="/dashboard/attendance"
            fee={he ? { due: 42500, next: daysFrom(-3), href: "/dashboard/fees", online: true, receipt: null } : null}
            homeworkDue={homework.length} homeworkHref="/dashboard/homework" result={{ avg: x.avg, band: x.band, exam: x.exam, href: "/dashboard/progress" }}
            insights={insights} minimum={75} detailHref="/dashboard/progress" />}
          days={<DaysCard days={x.days} href="/dashboard/attendance" />}
          marks={<MarksCard marks={x.marks} exam={x.exam} href={he ? "/dashboard/results" : "/dashboard/progress"} top={<MarksTop he={he} standing={standing} grade={x.band} />} />}
          comingUp={<ComingUpView items={coming} />}
          bus={<TransportCard serverNow={new Date().toISOString()} ride={ride} labels={busLabels(t)} />}
          notices={<NoticesCard items={notices} />}
          nextExam={<NextExamView he={he} today={iso(new Date())} name={he ? "End-semester exams" : "Half-Yearly Exams"}
            papers={he ? [{ date: daysFrom(12), subject: "Data Structures", time: "10:00" }, { date: daysFrom(14), subject: "Discrete Maths", time: "10:00" }, { date: daysFrom(16), subject: "Digital Logic", time: "14:00" }]
              : [{ date: daysFrom(12), subject: "English", time: "09:00" }, { date: daysFrom(13), subject: "Mathematics", time: "09:00" }, { date: daysFrom(15), subject: "Science", time: "09:00" }]} />}
          library={<LibraryView today={iso(new Date())} books={he ? [{ title: "Introduction to Algorithms", due: daysFrom(6) }, { title: "Computer Organization and Design", due: daysFrom(-2) }]
            : [{ title: "Wings of Fire", due: daysFrom(4) }, { title: "NCERT Science Exemplar, Class IX", due: daysFrom(-1) }]} />} />
      </AppShell>
    </I18nProvider>
  );
}
