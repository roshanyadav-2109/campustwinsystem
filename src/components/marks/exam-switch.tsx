"use client";
// The other exams of the same class and subject, one step away, and all of them side by side in one sheet.
// It moves through the shared navigate(), so the unsaved-marks guard can hold it.
import { usePathname, useSearchParams } from "next/navigation";
import { useI18n } from "@/i18n/provider";
import { fmtDate } from "@/i18n/format";
import { useNavigate } from "@/components/nav-progress";
import { Filter, FilterBar } from "@/ui/parts";

export function ExamSwitch({ exams, examId, sectionId, subjectId, yearId }: {
  exams: { id: number; name: string; assessed_on: string }[]; examId: number | null; sectionId: number; subjectId: number; yearId: number;
}) {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const path = usePathname();
  const params = useSearchParams();
  if (exams.length < 2) return null;
  const go = (v: string) => {
    const next = new URLSearchParams({ section: String(sectionId), subject: String(subjectId), year: String(yearId) });
    if (v === "all") next.set("view", "grid"); else next.set("assessment", v);
    const back = params.get("back");
    if (back) next.set("back", back);
    navigate(`${path}?${next.toString()}`);
  };
  return (
    <FilterBar label={t("marks.assessment")}>
      <Filter label={t("marks.assessment")} value={examId ? String(examId) : "all"} onChange={go}
        options={[...exams.map((a) => ({ value: String(a.id), label: `${a.name} ${fmtDate(locale, a.assessed_on, { day: "numeric", month: "short" })}` })), { value: "all", label: `All ${exams.length} exams` }]} />
    </FilterBar>
  );
}
