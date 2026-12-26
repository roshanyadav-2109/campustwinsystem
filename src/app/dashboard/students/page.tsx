import { canSetUp } from "@/lib/roles";
import { getSession } from "@/lib/session";
import { getStudentRecords } from "@/app/dashboard/students/manage/data";
import { getDashT } from "@/i18n/server";
import { getStaffScope, getSectionStudents, type YearOpt, type SectionOpt } from "@/lib/data/scope";
import { createClient } from "@/lib/supabase/server";
import { PageHead, Empty, Btn, BtnRow, FilterBar, Filter, Input, Face } from "@/ui/parts";
import { OpenButton } from "@/ui/kit";
import { StudentRoster } from "@/components/teacher/student-roster";
import { getDateAttendance } from "@/lib/data/attendance";
import { GoRow } from "@/components/teacher/go-row";
import tb from "@/components/teacher/teacher.module.css";

import { numParam, strParam } from "@/lib/utils";
import { guardTab } from "@/lib/access";

type SP = Promise<Record<string, string | string[] | undefined>>;
const num = numParam;
const BASE = "/dashboard/students";

// Search box in the filter bar: a plain GET form, so it works before any script loads.
function Search({ q }: { q?: string }) {
  return (
    <form action={BASE} role="search" className="w-[240px] max-w-full">
      <Input type="search" name="q" defaultValue={q} placeholder="Name or admission no" aria-label="Search students" />
    </form>
  );
}

// Year and section as blue words with a menu (links, no script needed).
function Scope({ years, sections, yearId, sectionId }: { years: YearOpt[]; sections: SectionOpt[]; yearId: number; sectionId: number }) {
  return (
    <FilterBar label="Students filters" right={<Search />}>
      <Filter label="Year" items={years.map((y) => ({
        href: `${BASE}?year=${y.id}&section=${sectionId}`, label: `${y.name}${y.is_current ? " ★" : ""}`, active: y.id === yearId,
      }))} />
      <Filter label="Section" items={sections.map((s) => ({
        href: `${BASE}?year=${yearId}&section=${s.id}`, label: `${s.class_name}-${s.name}`, active: s.id === sectionId,
      }))} />
    </FilterBar>
  );
}

export default async function StudentsPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/students");
  if (denied) return denied;
  const sp = await searchParams;
  const { t } = await getDashT();
  const scope = await getStaffScope();
  if (!scope.sections.length || !scope.currentYearId) {
    return (
      <div>
        <PageHead title={t("nav.students")} />
        <Empty icon="students" title={t("common.noData")} />
      </div>
    );
  }
  const yearId = num(sp.year) ?? scope.currentYearId;
  const canEditRecords = canSetUp(await getSession());
  const actions = canEditRecords ? (
    <BtnRow>
      <Btn href="/dashboard/students/manage">Import</Btn>
      <Btn kind="primary" icon="new" href="/dashboard/students/manage?add=1">Add</Btn>
    </BtnRow>
  ) : null;

  // Search from the top bar: name or admission number, across every section
  // this person may see (the database limits it to their own scope).
  const q = (strParam(sp.q) ?? "").trim();
  if (q) {
    const results = await searchStudents(q, scope.currentYearId);
    const yr = scope.currentYearId;
    return (
      <div>
        <PageHead title={`Search: ${q}`} back={{ href: BASE, label: t("nav.students") }}><Search q={q} />{actions}</PageHead>
        {results.length ? (
          <table className={`kc-stick w-full text-left ${tb.table}`}>
            <thead><tr><th>Student</th><th>Class</th><th className="max-lg:hidden">Roll</th><th className="max-lg:hidden">Admission no</th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
            <tbody>{results.map((r) => {
              const href = `/dashboard/progress?studentId=${r.id}${r.sectionId ? `&section=${r.sectionId}&year=${yr}` : ""}`;
              return (
                <GoRow key={r.id} href={href}>
                  <th scope="row" className="font-normal"><span className="flex min-w-0 items-center gap-3"><Face name={r.name} photo={r.photo} gender={r.gender} official={false} size={28} />{r.name}</span></th><td>{r.classSection ?? "No class"}</td>
                  <td className="tabular-nums max-lg:hidden">{r.roll ?? ""}</td><td className="max-lg:hidden">{r.admissionNo}</td>
                  <td className="kc-go"><OpenButton label={`Open ${r.name}`} href={href} /></td>
                </GoRow>
              );
            })}</tbody>
          </table>
        ) : <Empty art="no-results" icon="students" title={t("transport.noResults")} line="Try the admission number" />}
      </div>
    );
  }

  const section = scope.sections.find((s) => s.id === num(sp.section)) ?? scope.sections.find((s) => !scope.isAdmin && s.id === scope.classSectionId) ?? scope.sections[0]; // a class teacher's own class first

  // Who may edit details here: the office and principal for everyone, a class
  // teacher for their own class — and only this year's roster (that is what an edit changes).
  const session = await getSession();
  const isOffice = session?.staffRole === "office" || session?.staffRole === "principal";
  const ownClass = scope.sectionMeta.some((m) => m.id === section.id && m.isClassTeacher);
  const mode: "none" | "teacher" | "office" =
    yearId !== scope.currentYearId ? "none" : isOffice ? "office" : ownClass ? "teacher" : "none";

  const roster = await getSectionStudents(section.id, yearId);
  const records = mode === "none" ? [] : [...(await getStudentRecords(roster.map((s) => s.id), yearId)).values()];
  // today's marks, for the Today column and the Present / Absent filters (this year only)
  const today = yearId === scope.currentYearId ? Object.fromEntries(await getDateAttendance(section.id, new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10))) : {};
  // every student's mark on the last five marked days, so the attendance graph can follow the ticks
  const supabase = await createClient();
  const { data: daily } = yearId === scope.currentYearId ? await supabase.rpc("section_attendance_daily" as never, { p_section: section.id, p_days: 5 } as never) : { data: null };
  const dates = Array.isArray(daily) ? (daily as { on_date: string }[]).map((d) => d.on_date).slice(-5) : [];
  const marks = Object.fromEntries(await Promise.all(dates.map(async (d) => [d, Object.fromEntries(await getDateAttendance(section.id, d))] as const)));
  const sectionRefs = scope.sections.map((s) => ({
    id: s.id, label: `${s.class_name}-${s.name}`, className: s.class_name, sectionName: s.name, classLevel: s.class_level,
  }));

  const filters = <Scope years={scope.years} sections={scope.sections} yearId={yearId} sectionId={section.id} />;
  return (
    <div>
      <PageHead title={t("nav.students")}>{actions}</PageHead>
      {roster.length ? <StudentRoster key={`${section.id}-${yearId}`} roster={roster} records={records} sectionId={section.id} yearId={yearId} canEdit={mode !== "none"} office={mode === "office"} higherEd={!!session?.school.higherEd} sections={sectionRefs} filters={filters} today={today} marks={marks} />
        : <>{filters}<Empty art="no-students" icon="students" title="No students yet" action={canEditRecords ? <Btn href="/dashboard/students/manage?add=1">Add students</Btn> : undefined} /></>}
    </div>
  );
}

// Students whose name or admission number contains the search text, with their
// class and roll number for this year. RLS keeps each person to their own scope.
async function searchStudents(q: string, yearId: number) {
  const supabase = await createClient();
  // Characters that would break the filter syntax are dropped, not escaped.
  const term = q.replace(/[,()%*\\]/g, " ").trim().slice(0, 60);
  if (!term) return [];
  const { data: students } = await supabase
    .from("student")
    .select("id, full_name, admission_no, photo_path, gender")
    .or(`full_name.ilike.%${term}%,admission_no.ilike.%${term}%`)
    .order("full_name")
    .limit(50);
  const ids = (students ?? []).map((s) => s.id);
  if (!ids.length) return [];
  const { data: enr } = await supabase
    .from("student_enrollment")
    .select("student_id, roll_no, section_id, section:section_id(name, class:class_id(name))")
    .eq("academic_year_id", yearId)
    .in("student_id", ids);
  const byStudent = new Map((enr ?? []).map((e) => [e.student_id, e]));
  return (students ?? []).map((s) => {
    const e = byStudent.get(s.id);
    const sec = e?.section as unknown as { name: string; class: { name: string } | null } | null;
    return {
      id: s.id,
      name: s.full_name,
      photo: s.photo_path as string | null,
      gender: s.gender as string | null,
      admissionNo: s.admission_no,
      roll: e?.roll_no ?? null,
      sectionId: e?.section_id ?? null,
      classSection: sec ? (sec.class ? `${sec.class.name}-${sec.name}` : sec.name) : null,
    };
  });
}
