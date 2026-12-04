"use client";
import { useSearchParams, usePathname } from "next/navigation";
import { useI18n } from "@/i18n/provider";
import { fmtDate } from "@/i18n/format";
import type { YearOpt, SectionMeta } from "@/lib/data/scope";
import type { AssessmentOpt } from "@/lib/data/marks";
import { useNavigate } from "@/components/nav-progress";
import { FilterBar, Filter } from "@/ui/parts";

// Year, section, subject and exam as one filter bar of blue words. Changing one moves through the
// shared navigate(), so the unsaved-marks guard can hold it. `right` holds the view switch.
export function MarksScopeBar({
  years, sectionMeta, assessments, yearId, sectionId, subjectId, assessmentId, right,
}: {
  years: YearOpt[];
  sectionMeta: SectionMeta[];
  assessments: AssessmentOpt[];
  yearId: number;
  sectionId: number;
  subjectId: number | null;
  assessmentId: number | null;
  right?: React.ReactNode;
}) {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const pathname = usePathname();
  const params = useSearchParams();

  const current = sectionMeta.find((s) => s.id === sectionId) ?? sectionMeta[0];
  const subjectOptions = current?.subjects ?? [];

  function update(patch: Record<string, string>, resetAssessment = false, resetSubject = false) {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k); }
    if (resetSubject) next.delete("subject");
    if (resetAssessment) next.delete("assessment");
    navigate(`${pathname}?${next.toString()}`);
  }

  // a disabled "—" first when nothing is picked, as before
  const none = { value: "", label: "—" };
  return (
    <FilterBar label="Marks filters" right={right}>
      <Filter label={t("common.year")} value={String(yearId)} onChange={(v) => update({ year: v }, true, true)}
        options={years.map((y) => ({ value: String(y.id), label: `${y.name}${y.is_current ? " ★" : ""}` }))} />
      <Filter label={t("common.section")} value={String(sectionId)} onChange={(v) => update({ section: v }, true, true)}
        options={sectionMeta.map((s) => ({ value: String(s.id), label: `${s.label}${s.isClassTeacher ? " · " + t("dashboard.myClass") : ""}` }))} />
      <Filter label={t("common.subject")} value={subjectId ? String(subjectId) : ""} onChange={(v) => update({ subject: v }, true)}
        options={[...(subjectId ? [] : [none]), ...subjectOptions.map((s) => ({ value: String(s.id), label: s.name }))]} />
      <Filter label={t("marks.assessment")} value={assessmentId ? String(assessmentId) : ""} onChange={(v) => update({ assessment: v })}
        disabled={!assessments.length}
        options={[...(assessmentId ? [] : [none]), ...assessments.map((a) => ({ value: String(a.id), label: `${a.name} · ${fmtDate(locale, a.assessed_on, { day: "numeric", month: "short" })}` }))]} />
    </FilterBar>
  );
}
