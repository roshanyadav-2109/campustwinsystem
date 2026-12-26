"use client";
// Who teaches what this year: every allotment as one row, by class, section or teacher.
import { useMemo, useState } from "react";
import { useT } from "@/i18n/provider";
import { Btn, Face, Filter, FilterBar, PageHead } from "@/ui/parts";
import { Records } from "@/components/student/records";

export type AllotRow = { id: number; staffName: string; staffPhoto?: string | null; staffGender?: string | null; className: string; classLevel: number; sectionLabel: string; subject: string | null; isCt: boolean };

export function AllotmentsTable({ rows, initialTeacher = "", editHref }: { rows: AllotRow[]; initialTeacher?: string; editHref?: string }) {
  const t = useT();
  const [cls, setCls] = useState("");
  const [section, setSection] = useState("");
  const [teacher, setTeacher] = useState(initialTeacher);
  const classes = useMemo(() => { const m = new Map(rows.map((r) => [r.className, r.classLevel])); return [...m].sort((a, b) => a[1] - b[1]).map(([n]) => n); }, [rows]);
  const sections = useMemo(() => [...new Set(rows.filter((r) => !cls || r.className === cls).map((r) => r.sectionLabel))].sort(), [rows, cls]);
  const teachers = useMemo(() => [...new Set(rows.map((r) => r.staffName))].sort(), [rows]);
  const shown = rows.filter((r) => (!cls || r.className === cls) && (!section || r.sectionLabel === section) && (!teacher || r.staffName === teacher))
    .sort((a, b) => a.classLevel - b.classLevel || a.sectionLabel.localeCompare(b.sectionLabel) || Number(b.isCt) - Number(a.isCt) || (a.subject ?? "").localeCompare(b.subject ?? ""));
  const opts = (list: string[]) => [{ value: "", label: t("common.all") }, ...list.map((x) => ({ value: x, label: x }))];
  return (
    <>
      <PageHead title={t("nav.allotments")}>{editHref && <Btn kind="primary" href={editHref}>Change allotments</Btn>}</PageHead>
      {rows.length > 0 && (
        <FilterBar clear={cls || section || teacher ? () => { setCls(""); setSection(""); setTeacher(""); } : null}>
          <Filter label={t("common.class")} value={cls} changed={!!cls} options={opts(classes)} onChange={(v) => { setCls(v); setSection(""); }} />
          <Filter label={t("common.section")} value={section} changed={!!section} options={opts(sections)} onChange={setSection} />
          <Filter label={t("roles.teacher")} value={teacher} changed={!!teacher} options={opts(teachers)} onChange={setTeacher} />
        </FilterBar>
      )}
      <Records art="no-results"<AllotRow> key={`${cls}|${section}|${teacher}`} title={t("nav.allotments")} rows={shown} page={50} none={rows.length ? "Nothing matches these filters." : "No teachers are allotted this year yet."} rowKey={(r) => String(r.id)} name={(r) => r.staffName}
        cols={[
          { head: t("common.section"), width: "20%", cell: (r) => r.sectionLabel }, { head: t("common.subject"), cell: (r) => (r.isCt && !r.subject ? "" : r.subject ?? "") },
          { head: t("roles.teacher"), lead: true, width: "30%", cell: (r) => <span className="flex min-w-0 items-center gap-3"><Face name={r.staffName} photo={r.staffPhoto} gender={r.staffGender} size={28} />{r.staffName}</span> }, { head: t("roles.class_teacher"), width: "150px", cell: (r) => (r.isCt ? "Yes" : "") },
        ]} />
    </>
  );
}
