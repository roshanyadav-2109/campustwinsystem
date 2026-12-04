import { RosterGrid } from "@/components/students/roster-grid";
import { getSession } from "@/lib/session";
import { getStudentRecords } from "@/app/dashboard/students/manage/data";
import { getDashT } from "@/i18n/server";
import { getStaffScope, getSectionStudents, type YearOpt, type SectionOpt } from "@/lib/data/scope";
import { createClient } from "@/lib/supabase/server";
import {
  Card, PageHead, Metric, Split, Ring, Empty, Btn, BtnRow, FilterBar, Filter, RowBlock, Input, CAT, fmtNum,
} from "@/ui/parts";
import { Crumb } from "@/ui/breadcrumbs";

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
      <div className="mx-auto max-w-[1240px]">
        <PageHead title={t("nav.students")} />
        <Card><Empty icon="students" title={t("common.noData")} /></Card>
      </div>
    );
  }
  const yearId = num(sp.year) ?? scope.currentYearId;
  const canEditRecords = (await getSession())?.staffRole === "office";
  const actions = canEditRecords ? (
    <BtnRow>
      <Btn href="/dashboard/students/manage">Import</Btn>
      <Btn kind="primary" icon="new" href="/dashboard/students/manage">Add</Btn>
    </BtnRow>
  ) : null;

  // Search from the top bar: name or admission number, across every section
  // this person may see (the database limits it to their own scope).
  const q = (strParam(sp.q) ?? "").trim();
  if (q) {
    const results = await searchStudents(q, scope.currentYearId);
    const yr = scope.currentYearId;
    return (
      <div className="mx-auto max-w-[1240px]">
        <FilterBar label="Students filters" right={<Search q={q} />}>
          <Filter label="Section" items={[{ href: BASE, label: "All sections", active: false }]} />
        </FilterBar>
        <PageHead title={t("nav.students")} sub={`“${q}” · ${fmtNum(results.length)}`}>{actions}</PageHead>
        <Card title="Results" count={results.length ? fmtNum(results.length) : undefined} flush>
          {results.length ? (
            <div>
              {results.map((r) => (
                <RowBlock key={r.id} name={r.name} lead={r.roll ?? "–"} code={r.admissionNo}
                  href={r.sectionId ? `/dashboard/progress?studentId=${r.id}&section=${r.sectionId}&year=${yr}` : `/dashboard/progress?studentId=${r.id}`}
                  aside={<span className="text-[14px] font-normal text-[var(--ct-muted)]">{r.classSection ?? "—"}</span>} />
              ))}
            </div>
          ) : (
            <div className="p-5"><Empty icon="students" title={t("transport.noResults")} line="Try the admission number" /></div>
          )}
        </Card>
      </div>
    );
  }

  const section = scope.sections.find((s) => s.id === num(sp.section)) ?? scope.sections[0];

  // Who may edit details here: the office and principal for everyone, a class
  // teacher for their own class — and only this year's roster (that is what an edit changes).
  const session = await getSession();
  const isOffice = session?.staffRole === "office" || session?.staffRole === "principal";
  const ownClass = scope.sectionMeta.some((m) => m.id === section.id && m.isClassTeacher);
  const mode: "none" | "teacher" | "office" =
    yearId !== scope.currentYearId ? "none" : isOffice ? "office" : ownClass ? "teacher" : "none";

  const roster = await getSectionStudents(section.id, yearId);
  const records = mode === "none" ? [] : [...(await getStudentRecords(roster.map((s) => s.id), yearId)).values()];
  const sectionRefs = scope.sections.map((s) => ({
    id: s.id, label: `${s.class_name}-${s.name}`, className: s.class_name, sectionName: s.name, classLevel: s.class_level,
  }));

  const secName = `${section.class_name}-${section.name}`;
  return (
    <div className="mx-auto max-w-[1240px]">
      <Crumb items={[secName]} />
      <Scope years={scope.years} sections={scope.sections} yearId={yearId} sectionId={section.id} />
      <PageHead title={t("nav.students")} sub={fmtNum(roster.length)}>{actions}</PageHead>
      <div className="flex flex-col gap-4">
        {roster.length > 0 && <SectionSummary roster={roster} records={records} addHref={canEditRecords ? "/dashboard/students/manage" : undefined} />}
        <Card icon="students" title={`Class ${secName}`} count={roster.length ? fmtNum(roster.length) : undefined} flush>
          {roster.length === 0 ? (
            <div className="p-5">
              <Empty icon="students" title="No students yet"
                action={canEditRecords ? <Btn href="/dashboard/students/manage">Add students</Btn> : undefined} />
            </div>
          ) : (
            <RosterGrid roster={roster} records={records} sectionId={section.id} yearId={yearId} mode={mode} sections={sectionRefs} />
          )}
        </Card>
      </div>
    </div>
  );
}

// The section at a glance, one row of figures split by rules: how many (girls and boys as a split bar),
// photos on file as a ring, and how many have no parent phone (only when the records are loaded).
function SectionSummary({ roster, records, addHref }: {
  roster: { photo?: string | null }[];
  records: { gender: string | null; phone: string | null; guardian: { phone: string | null } | null }[];
  addHref?: string;
}) {
  const n = roster.length;
  const girls = records.filter((r) => r.gender === "female").length;
  const boys = records.filter((r) => r.gender === "male").length;
  const photos = roster.filter((r) => r.photo).length;
  const noPhone = records.filter((r) => !(r.guardian?.phone || r.phone)).length;
  const pct = Math.round((photos / n) * 100);
  return (
    <Card>
      <div className="ct-metrics is-even items-center gap-y-4">
        <div className="min-w-[240px]">
          <Metric label="Students" value={fmtNum(n)} size={32} />
          {girls + boys > 0 && (
            <div className="mt-3">
              <Split label="Girls and boys" parts={[
                { key: "g", label: "Girls", value: girls, text: fmtNum(girls), color: CAT[2] },
                { key: "b", label: "Boys", value: boys, text: fmtNum(boys), color: CAT[0] },
              ]} />
            </div>
          )}
        </div>
        <Metric label="Photos" info="Students with a photo on file. ID cards need one." value={`${pct}%`}
          kind={photos === n ? "in" : photos === 0 ? "due" : "neutral"}
          mark={<Ring pct={pct} size={32} stroke={4} label={`Photos: ${photos}/${n}`} />} note={`${fmtNum(photos)}/${fmtNum(n)}`} />
        {records.length > 0 && (
          <Metric label="No phone" info="Students without a parent's phone number, so messages do not reach home."
            value={fmtNum(noPhone)} zero={!noPhone} kind={noPhone ? "due" : "neutral"} href={noPhone ? addHref : undefined} />
        )}
      </div>
    </Card>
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
    .select("id, full_name, admission_no")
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
      admissionNo: s.admission_no,
      roll: e?.roll_no ?? null,
      sectionId: e?.section_id ?? null,
      classSection: sec ? (sec.class ? `${sec.class.name}-${sec.name}` : sec.name) : null,
    };
  });
}
