import Link from "@/components/ui/hover-link";
import { RosterGrid } from "@/components/students/roster-grid";
import { getSession } from "@/lib/session";
import { getStudentRecords } from "@/app/dashboard/students/manage/data";
import { getDashT } from "@/i18n/server";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { Card, CardBody } from "@/components/ui/card";
import { ScopeBar } from "@/components/scope-bar";
import { getStaffScope, getSectionStudents } from "@/lib/data/scope";
import { createClient } from "@/lib/supabase/server";

import { numParam, strParam } from "@/lib/utils";
import { guardTab } from "@/lib/access";

type SP = Promise<Record<string, string | string[] | undefined>>;
const num = numParam;

export default async function StudentsPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/students");
  if (denied) return denied;
  const sp = await searchParams;
  const { t } = await getDashT();
  const scope = await getStaffScope();
  if (!scope.sections.length || !scope.currentYearId) {
    return (<div><PageHeader title={t("nav.students")} /><EmptyState title={t("common.noData")} /></div>);
  }
  const yearId = num(sp.year) ?? scope.currentYearId;
  const canEditRecords = (await getSession())?.staffRole === "office";

  // Search from the top bar: name or admission number, across every section
  // this person may see (the database limits it to their own scope).
  const q = (strParam(sp.q) ?? "").trim();
  if (q) {
    const results = await searchStudents(q, scope.currentYearId);
    return (
      <div>
        <PageHeader title={t("nav.students")} description={t("x.searchResults", { q })} />
        {results.length ? (
          <Card>
            <CardBody className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-[14px]">
                <thead>
                  <tr className="text-left text-[13px] text-ink-700">
                    <th className="py-2 font-semibold">{t("common.student")}</th>
                    <th className="py-2 font-semibold">{t("transport.admissionNo")}</th>
                    <th className="py-2 font-semibold">{t("common.class")}</th>
                    <th className="py-2 font-semibold">{t("dashboard.rollNo")}</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((r) => (
                    <tr key={r.id} className="hover:bg-panel">
                      <td className="py-2">
                        <Link prefetch={false} className="font-medium text-[#0F6CBD] hover:underline"
                          href={r.sectionId ? `/dashboard/progress?studentId=${r.id}&section=${r.sectionId}&year=${scope.currentYearId}` : `/dashboard/progress?studentId=${r.id}`}>
                          {r.name}
                        </Link>
                      </td>
                      <td className="py-2 tabular text-ink-900">{r.admissionNo}</td>
                      <td className="py-2 text-ink-900">{r.classSection ?? "—"}</td>
                      <td className="py-2 tabular text-ink-900">{r.roll ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardBody>
          </Card>
        ) : (
          <EmptyState art="no-results" title={t("transport.noResults")} hint={t("x.searchNone", { q })} />
        )}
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

  const yearName = scope.years.find((y) => y.id === yearId)?.name;
  return (
    <div className="mx-auto max-w-[1240px]">
      <header className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="ct-h1">{t("nav.students")}</h1>
          <p className="ct-sub mt-1">Class {section.class_name}-{section.name}{yearName ? ` · ${yearName}` : ""}</p>
        </div>
        {canEditRecords && <Link href="/dashboard/students/manage" className="ct-btn ct-btn-primary">{t("nav.studentRecords")}</Link>}
      </header>
      <ScopeBar years={scope.years} sections={scope.sections} yearId={yearId} sectionId={section.id} />
      {roster.length > 0 && <SectionSummary roster={roster} records={records} />}
      <section className="ct-card mt-4 px-5 pb-2 pt-1">
        {roster.length === 0 ? (
          <div className="py-10 text-center">
            <div className="text-[15px] font-semibold">No students in {section.class_name}-{section.name} yet</div>
            {canEditRecords && <Link href="/dashboard/students/manage" className="ct-meta ct-link mt-1 inline-block">Add students</Link>}
          </div>
        ) : (
          <RosterGrid roster={roster} records={records} sectionId={section.id} yearId={yearId} mode={mode} sections={sectionRefs} />
        )}
      </section>
    </div>
  );
}

// The section at a glance: how many, girls and boys, and how ready the records are
// (photos for ID cards, a parent's phone for messages). One card, one visual per figure.
function SectionSummary({ roster, records }: { roster: { photo?: string | null }[]; records: { gender: string | null; phone: string | null; guardian: { phone: string | null } | null }[] }) {
  const n = roster.length;
  const girls = records.filter((r) => r.gender === "female").length;
  const boys = records.filter((r) => r.gender === "male").length;
  const photos = roster.filter((r) => r.photo).length;
  const phones = records.filter((r) => r.guardian?.phone || r.phone).length;
  const pct = (a: number) => Math.round((a / n) * 100);
  const Ready = ({ label, have, href }: { label: string; have: number; href?: string }) => (
    <div className="min-w-0 flex-1 px-5 py-4">
      <div className="flex items-baseline justify-between gap-2">
        <span className="ct-meta">{label}</span>
        <span className="ct-meta">{have} of {n}</span>
      </div>
      <div className={`ct-track mt-3${have === n ? " is-done" : ""}`}><i style={{ width: `${pct(have)}%` }} /></div>
      <div className="mt-2 text-[13px] text-[var(--ct-text-2)]">
        {have === n ? "All done" : href ? <Link href={href} className="ct-link">{n - have} to add</Link> : `${n - have} to add`}
      </div>
    </div>
  );
  return (
    <section className="ct-card mt-4 flex flex-col divide-y divide-[var(--ct-line)] md:flex-row md:divide-x md:divide-y-0">
      <div className="min-w-0 flex-1 px-5 py-4">
        <div className="ct-meta">Students</div>
        <div className="mt-1.5 flex items-baseline gap-4">
          <span className="ct-fig text-[28px]">{n}</span>
          {girls + boys > 0 && (
            <span className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span className="ct-split"><i style={{ width: `${(girls / (girls + boys)) * 100}%`, background: "#17171a" }} /><i style={{ width: `${(boys / (girls + boys)) * 100}%`, background: "#a3a3ab", animationDelay: "60ms" }} /></span>
              <span className="flex gap-3">
                <span className="ct-meta inline-flex items-center gap-1.5"><i className="ct-dot" style={{ background: "#17171a" }} />Girls {girls}</span>
                <span className="ct-meta inline-flex items-center gap-1.5"><i className="ct-dot" style={{ background: "#a3a3ab" }} />Boys {boys}</span>
              </span>
            </span>
          )}
        </div>
      </div>
      <Ready label="Photos" have={photos} />
      {records.length > 0 && <Ready label="Parent phone" have={phones} href="/dashboard/students/manage" />}
    </section>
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
