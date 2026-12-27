"use client";
// The office moves one class into the next year: everyone is set to go up; the few who do not are opened, or ticked together.
import { StudentName } from "@/ui/student-name";
import { useState } from "react";
import { commitPromotion, type PromotionDecision } from "@/app/dashboard/promotion/actions";
import type { PromRow, SectionOpt } from "@/lib/data/promotion";
import { Figures } from "@/components/lead/figures";
import { usePanelOpen } from "@/components/student/record-list";
import { Notice, Records, useAct } from "@/components/student/records";
import { Btn, Filter, FilterBar, Fld, Note, Select } from "@/ui/parts";
import { Choices, SidePanel } from "@/ui/kit";

// "finish": a final programme year in a college or university; nothing is recorded here, the student finishes through Graduation
type Outcome = "promoted" | "retained" | "transferred" | "graduated" | "finish";
type Draft = { outcome: Outcome; toSectionId: number | null };
const WORD: Record<Outcome, string> = { promoted: "Promote", retained: "Keep back", transferred: "Leaving", graduated: "Passes out", finish: "Finishes (Graduation)" };

export function PromotionConsole({ fromYear, toYear, className, roster, sameSections, nextSections, graduating, finalYear = false }: {
  fromYear: number; toYear: number; className: string;
  roster: PromRow[]; sameSections: SectionOpt[]; nextSections: SectionOpt[]; graduating: boolean;
  /** colleges and universities: a final programme year, with no next year to promote into (0802) */
  finalYear?: boolean;
}) {
  const up: Outcome = graduating ? "graduated" : finalYear ? "finish" : "promoted";
  const auto = (cur: string) => nextSections.find((s) => s.name === cur)?.id ?? nextSections[0]?.id ?? null;
  // a sensible section when the outcome changes: the same letter in the next class, or the same section again
  const target = (r: PromRow, o: Outcome) => (o === "promoted" ? auto(r.sectionName) : o === "retained" ? r.sectionId : null);
  const [drafts, setDrafts] = useState<Record<number, Draft>>(() => Object.fromEntries(roster.map((r) => { const o = (r.outcome as Outcome) ?? up; return [r.id, { outcome: o, toSectionId: r.toSectionId ?? target(r, o) }]; })));
  const [on, setOn] = useState<Set<string>>(new Set());
  const [open, setOpen] = usePanelOpen<string>(null);
  const [to, setTo] = useState("auto");
  const { pending, run, problem, said, hush } = useAct();
  const setMany = (rs: PromRow[], o: Outcome) => setDrafts((d) => ({ ...d, ...Object.fromEntries(rs.map((r) => [r.id, { outcome: o, toSectionId: target(r, o) }])) }));
  const setSection = (rs: PromRow[], v: string) => setDrafts((d) => ({ ...d, ...Object.fromEntries(rs.filter((r) => d[r.id].outcome === "promoted").map((r) => [r.id, { ...d[r.id], toSectionId: v === "auto" ? auto(r.sectionName) : Number(v) }])) }));
  const n = (o: Outcome) => roster.filter((r) => drafts[r.id].outcome === o).length;
  const now = roster.find((r) => String(r.id) === open), options: Outcome[] = [up, "retained", "transferred"];
  const choices = (d: Draft) => (d.outcome === "promoted" ? nextSections : d.outcome === "retained" ? sameSections : []);
  const section = (r: PromRow) => { const d = drafts[r.id]; return choices(d).find((s) => s.id === d.toSectionId)?.name ?? ""; };
  const save = () => run(() => commitPromotion({ fromYear, toYear, rows: roster.filter((r) => drafts[r.id].outcome !== "finish").map((r) => {
    const d = drafts[r.id];
    return { student_id: r.id, outcome: d.outcome as PromotionDecision["outcome"], to_section_id: d.outcome === "promoted" || d.outcome === "retained" ? d.toSectionId : null };
  }) }), undefined, "Promotion saved.");
  return (
    <>
      <Figures items={[{ title: WORD[up], value: n(up) }, { title: "Keep back", value: n("retained") }, { title: "Leaving", value: n("transferred") }]} />
      {problem && <div className="mb-4"><Note ok={false}>{problem}</Note></div>}
      <Records art="no-students" title={className} rows={roster} rowKey={(r) => String(r.id)} name={(r) => r.name} none="No students in this class" page={70} open={open} onOpen={setOpen} tick={{ can: () => true, on, set: setOn }}
        bar={on.size ? (
          <div role="group" aria-label="For the chosen ones" className="mb-4 flex min-h-[44px] flex-wrap items-center gap-2"><span className="mr-1 font-semibold">{on.size} chosen</span>
            {options.map((o) => <Btn key={o} size={28} onClick={() => { setMany(roster.filter((r) => on.has(String(r.id))), o); setOn(new Set()); }}>{WORD[o]}</Btn>)}<Btn kind="quiet" size={28} onClick={() => setOn(new Set())}>Clear</Btn></div>
        ) : (
          <FilterBar label="Set for the class" right={<><Btn onClick={() => setMany(roster, up)}>Set everyone to {WORD[up].toLowerCase()}</Btn><Btn kind="primary" disabled={pending || !roster.length} onClick={save}>{pending ? "Saving" : "Save the promotion"}</Btn></>}>
            {!graduating && nextSections.length > 0 && <Filter label="New section" value={to} onChange={(v) => { setTo(v); setSection(roster, v); }} options={[{ value: "auto", label: "Same letter" }, ...nextSections.map((s) => ({ value: String(s.id), label: s.name }))]} />}
          </FilterBar>
        )}
        cols={[{ head: "Roll", cell: (r) => r.roll ?? "", align: "r", width: "8%" }, { head: "Student", cell: (r) => <StudentName id={r.id} name={r.name} />, lead: true }, { head: "Section now", cell: (r) => r.sectionName, width: "16%" }, { head: "Outcome", cell: (r) => WORD[drafts[r.id].outcome], width: "24%" }, { head: "New section", cell: section, width: "16%" }]} />
      {finalYear && <p className="mt-4 text-[13px] text-[var(--ct-muted)]">Final year students finish through Graduation. Mark here only those kept back or leaving.</p>}
      <SidePanel open={!!now} onClose={() => setOpen(null)} title={now?.name ?? ""} foot={now && <Btn kind="primary" onClick={() => setOpen(null)}>Keep</Btn>}>
        {now && <div className="space-y-5">
          <Fld label="Outcome"><Choices label="Outcome" value={drafts[now.id].outcome} onChange={([o]) => setMany([now], o as Outcome)} options={options.map((o) => ({ value: o, label: WORD[o] }))} /></Fld>
          {choices(drafts[now.id]).length > 0 && <Fld label="Section" htmlFor="pc-sec"><Select id="pc-sec" value={drafts[now.id].toSectionId ?? ""} onChange={(e) => setDrafts((d) => ({ ...d, [now.id]: { ...d[now.id], toSectionId: Number(e.target.value) } }))}>{choices(drafts[now.id]).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Fld>}
          <p>Nothing is saved until you press Save the promotion.</p>
        </div>}
      </SidePanel>
      <Notice said={said} onClose={hush} />
    </>
  );
}
