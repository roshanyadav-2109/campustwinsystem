import { chosenChildCookie } from "@/lib/chosen-child-server";
import { canSetUp } from "@/lib/roles";
import { getSession, getCurrentYear } from "@/lib/session";
import { getStaffScope } from "@/lib/data/scope";
import { getMyChildren } from "@/lib/data/analytics";
import {
  getPeriods, getSectionSlots, getStaffSlots, sectionCells, teacherCells, getStudentSection,
  getTeachingStaff, getSectionAllotments, schoolToday,
} from "@/lib/data/schedule";
import { StudentWeek, WeekDownload } from "@/components/schedule/student-week";
import { None } from "@/components/student/record-list";
import { Btn, Choice, Empty, PageHead } from "@/ui/parts";
import { WeekGrid } from "@/components/schedule/week-grid";
import { ScheduleFilters } from "@/components/schedule/schedule-filters";
import { TimetableEditor } from "@/components/schedule/timetable-editor";
import { BellScheduleForm } from "@/components/schedule/bell-schedule-form";
import { numParam, strParam } from "@/lib/utils";
import { guardTab } from "@/lib/access";
import { higherWords } from "@/i18n/translate";

type SP = Promise<Record<string, string | string[] | undefined>>;
const TITLE = "Schedule";

function NotSetUp({ family }: { family?: boolean }) {
  if (family) return <div><PageHead title={TITLE} /><None art="not-set-up">The timetable isn&apos;t ready yet</None></div>;
  return <div><PageHead title={TITLE} /><Empty art="not-set-up" icon="calendar" title="The timetable isn't ready yet" line="The office will set it up." /></div>;
}

export default async function SchedulePage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/schedule");
  if (denied) return denied;
  const sp = await searchParams;
  const [session, year, bell] = await Promise.all([getSession(), getCurrentYear(), getPeriods()]);
  if (!session) return null;
  const family = session.role === "student" || session.role === "guardian";
  if (bell.missing) return <NotSetUp family={family} />;
  if (!year && family) return <div><PageHead title={TITLE} /><None art="no-school-year">{higherWords("No school year is open yet", session.school.edition)}</None></div>;
  if (!year) return <div><PageHead title={TITLE} /><Empty art="no-school-year" icon="calendar" title={higherWords("No school year is open yet", session.school.edition)} line="The office starts the new year on the Promotion page." /></div>;

  const periods = bell.periods;
  const today = schoolToday();
  // the timetable is set up by the office, the main admin or the IT coordinator (1005)
  const isOffice = canSetUp(session);

  if (!periods.length && !isOffice) return <NotSetUp family={family} />;

  // ---- Student / parent: their own section ----
  if (family) {
    let studentId = session.studentId;
    let children: { id: number; full_name: string }[] = [];
    if (session.role === "guardian") {
      children = await getMyChildren();
      const want = numParam(sp.child) ?? await chosenChildCookie();
      studentId = children.find((c) => c.id === want)?.id ?? children[0]?.id ?? null;
    }
    const section = studentId ? await getStudentSection(studentId, year.id) : null;
    const cells = section ? await sectionCells(await getSectionSlots(section.id, year.id)) : {};
    return (
      <div>
        <PageHead title={TITLE}>
          {section && Object.keys(cells).length > 0 && <WeekDownload periods={periods} cells={cells} title={section.label} />}
        </PageHead>
        {children.length > 1 && (
          <Choice label="Choose a child" items={children.map((c) => ({ href: `/dashboard/schedule?child=${c.id}`, label: c.full_name, active: c.id === studentId }))} />
        )}
        {section ? <StudentWeek key={section.id} periods={periods} cells={cells} today={today} section={section.label} />
          : <None>{higherWords("You're not in a class this year. Please ask the school office.", session.school.edition)}</None>}
      </div>
    );
  }

  // ---- Principal / office: any class or any teacher ----
  if (session.seesAll) {
    const [scope, teachers] = await Promise.all([getStaffScope(), getTeachingStaff()]);
    const sections = scope.sectionMeta.map((m) => ({ id: m.id, name: m.label, classId: m.classId }));
    const teacherId = numParam(sp.teacher);
    const mode: "section" | "teacher" = teacherId && teachers.some((t) => t.id === teacherId) ? "teacher" : "section";
    const section = sections.find((s) => s.id === numParam(sp.section)) ?? sections[0];
    const editing = isOffice && mode === "section" && !!section && strParam(sp.edit) === "1";
    const bellOpen = isOffice && (strParam(sp.bell) === "1" || !periods.length);

    const here = section ? `?section=${section.id}` : "";
    if (bellOpen) return <div><PageHead title="Bell times" back={periods.length ? { href: `/dashboard/schedule${here}`, label: TITLE } : undefined} /><BellScheduleForm periods={periods} /></div>;
    const setUp = isOffice && <><Btn href={`/dashboard/schedule?bell=1${section ? `&section=${section.id}` : ""}`}>Bell times</Btn><Btn href="/dashboard/schedule/generate">Make the timetable</Btn></>;
    if (!sections.length) return <div><PageHead title={TITLE}>{setUp}</PageHead><Empty art="no-students" icon="classes" title="No classes found" /></div>;

    const slots = mode === "section" ? await getSectionSlots(section.id, year.id) : [];
    if (editing) {
      const { bySubject, classTeacher } = await getSectionAllotments(section.id, year.id);
      const subjects = (scope.subjectsByClass[section.classId] ?? scope.subjects).map((s) => ({ id: s.id, name: s.name }));
      return (
        <div>
          <PageHead title={`Timetable of ${section.name}`} back={{ href: `/dashboard/schedule${here}`, label: TITLE }} />
          <TimetableEditor key={section.id} sectionId={section.id} sectionLabel={section.name} yearId={year.id}
            periods={periods} slots={slots} subjects={subjects} bySubject={bySubject} classTeacher={classTeacher}
            allStaff={teachers} otherSections={sections.filter((s) => s.id !== section.id).map(({ id, name }) => ({ id, name }))} />
        </div>
      );
    }

    const cells = mode === "teacher" && teacherId ? await teacherCells(await getStaffSlots(teacherId, year.id)) : await sectionCells(slots);
    const who = mode === "teacher" ? teachers.find((t) => t.id === teacherId)?.name ?? "Teacher" : section.name;
    return (
      <div>
        <PageHead title={TITLE}>
          {Object.keys(cells).length > 0 && <WeekDownload periods={periods} cells={cells} title={who} />}
          {setUp}
          {isOffice && mode === "section" && <Btn kind="primary" icon="edit" href={`/dashboard/schedule?section=${section.id}&edit=1`}>Edit timetable</Btn>}
        </PageHead>
        <ScheduleFilters mode={mode} sections={sections.map(({ id, name }) => ({ id, name }))} teachers={teachers} sectionId={section.id} teacherId={mode === "teacher" ? teacherId : null} />
        <WeekGrid key={`${mode}-${mode === "teacher" ? teacherId : section.id}`} periods={periods} cells={cells} today={today} label={who} own={mode === "teacher"} none={mode === "teacher" ? "No periods yet" : "No lessons entered yet"} />
      </div>
    );
  }

  // ---- Teachers (and other staff): my week, or my class's week ----
  if (!session.staffId) return <div><PageHead title={TITLE} /><Empty icon="calendar" title="Nothing to show" /></div>;
  const scope = await getStaffScope();
  const myClass = scope.classSectionId ? scope.sectionMeta.find((m) => m.id === scope.classSectionId) ?? null : null;
  const ofClass = myClass && strParam(sp.view) === "class" ? myClass : null;
  const cells = ofClass ? await sectionCells(await getSectionSlots(ofClass.id, year.id)) : await teacherCells(await getStaffSlots(session.staffId, year.id));
  return (
    <div>
      <PageHead title={TITLE}>{Object.keys(cells).length > 0 && <WeekDownload periods={periods} cells={cells} title={ofClass ? ofClass.label : "My week"} />}</PageHead>
      {myClass && <Choice label="Whose week" items={[{ href: "/dashboard/schedule", label: "My week", active: !ofClass }, { href: "/dashboard/schedule?view=class", label: `My class, ${myClass.label}`, active: !!ofClass }]} />}
      <WeekGrid key={ofClass ? "class" : "mine"} periods={periods} cells={cells} today={today} label={ofClass ? ofClass.label : session.fullName ?? "My week"} own={!ofClass} none={ofClass ? "No lessons added yet" : "You don't have any periods yet"} />
    </div>
  );
}
