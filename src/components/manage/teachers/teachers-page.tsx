"use client";
// Teachers and assignments: the staff list, and who teaches what in each section this year. #assignments leads to the second part
// (the Allotments page links there). One notice and one problem line for the whole page.
import { useSearchParams } from "next/navigation";
import { PanelButton, useClosePanel } from "@/components/student/record-list";
import { Notice, useAct } from "@/components/student/records";
import { SettingsHead, Views } from "@/components/settings/kit";
import { addStaff } from "@/app/dashboard/settings/teachers/actions";
import { Assignments, sectionName, type AssignRow, type SectionOpt, type SubjectOpt } from "./assignments";
import { StaffForm, StaffList, type StaffRow } from "./staff-list";
import { StaffImport } from "./staff-import";

function AddStaff({ act, canGrantManagement }: { act: ReturnType<typeof useAct>; canGrantManagement: boolean }) {
  const close = useClosePanel();
  return (
    <StaffForm act={act} canGrantManagement={canGrantManagement} save="Add" onSave={(input) => act.run(() => addStaff(input), close, `${input.fullName.trim()} added`)} />
  );
}

export function TeachersPage({ yearName, staff, sections, subjects, classSubjects, rows, signInHelp, transportTick, coordinatorTick, canGrantManagement }: {
  yearName: string; staff: StaffRow[]; sections: SectionOpt[]; subjects: SubjectOpt[]; classSubjects: [number, number][]; rows: AssignRow[];
  signInHelp: boolean; transportTick: boolean; coordinatorTick: boolean; canGrantManagement: boolean;
}) {
  const act = useAct();
  const adding = useSearchParams().get("add") === "1"; // "Add a teacher" in the top search
  const sectionOf = new Map(sections.map((s) => [s.id, sectionName(s)])), subjectOf = new Map(subjects.map((s) => [s.id, s.name]));
  const teaches = new Map<number, string>();
  for (const r of rows) {
    const what = r.subjectId === null ? `Class teacher of ${sectionOf.get(r.sectionId) ?? ""}` : `${subjectOf.get(r.subjectId) ?? ""} in ${sectionOf.get(r.sectionId) ?? ""}`;
    teaches.set(r.staffId, teaches.has(r.staffId) ? `${teaches.get(r.staffId)}; ${what}` : what);
  }
  return (
    <>
      <SettingsHead title="Teachers and assignments" actions={<>
        <PanelButton label="Upload a list" title="Upload a list of staff" icon="upload-simple" kind="secondary"><StaffImport /></PanelButton>
        <PanelButton label="Add staff" icon="plus" startOpen={adding}><AddStaff act={act} canGrantManagement={canGrantManagement} /></PanelButton>
      </>} />
      <Views label="Teachers and assignments" items={[
        { id: "staff", label: "Staff", body: <StaffList staff={staff} act={act} teaches={teaches} signInHelp={signInHelp} transportTick={transportTick} coordinatorTick={coordinatorTick} canGrantManagement={canGrantManagement} /> },
        { id: "assignments", label: `Who teaches what, ${yearName}`, body: <Assignments act={act} staff={staff.map((s) => ({ id: s.id, fullName: s.fullName, role: s.role, photoUrl: s.photoUrl, gender: s.gender }))} sections={sections} subjects={subjects} classSubjects={classSubjects} rows={rows} /> },
      ]} />
      <Notice said={act.said} onClose={act.hush} />
    </>
  );
}
