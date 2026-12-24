"use client";
// What a programme needs for the degree: the requirements in one line, then the credit categories, compulsory courses and other
// conditions. Adding and changing open at the side.
import { useState } from "react";
import { num } from "@/components/graduation/bits";
import type { Opt } from "@/components/graduation/staff-graduation";
import { CourseField, Loading, PartList, SaveBtn, useDesk, type Head } from "@/components/graduation/frame";
import { loadRules, saveRule, addCategory, removeRulePart, addRuleCourse, addExtra, type RuleSet } from "@/app/dashboard/graduation/actions";
import { Btn, Empty, Filter, FilterBar, Fld, Input, Note } from "@/ui/parts";
import { Checkbox, FactsRow, Radio, SidePanel } from "@/ui/kit";

const KINDS: Record<string, string> = { core: "Core", elective: "Elective", lab: "Lab", project: "Project", aec: "AEC", sec: "SEC", vac: "VAC" };
type Match = "kinds" | "open" | "mooc";
const MATCH: Record<Match, [string, string]> = { kinds: ["Course types of the programme", ""], open: ["Open electives", "Courses outside the programme, or offered in as open"], mooc: ["Online courses", "SWAYAM, NPTEL and others, once approved"] };
type Panel = "needs" | "category" | "course" | "extra" | null;
const TITLE: Record<string, string> = { needs: "Degree requirements", category: "Add a category", course: "Add a compulsory course", extra: "Add a condition" };

export function RulesPanel({ programmes, courses, head }: { programmes: Opt[]; courses: Opt[]; head: Head }) {
  const [prog, setProg] = useState<number>(programmes[0]?.id ?? 0);
  const { data, error, msg, setMsg, pending, act, note } = useDesk(() => loadRules(prog), prog);
  const [panel, setPanel] = useState<Panel>(null);
  const show = (p: Panel) => { setMsg(null); setPanel(p); };
  const close = () => setPanel(null);
  if (!programmes.length) return <>{head()}<Empty title="No programmes yet" line="Add them in Settings, Programmes and courses." /></>;
  const rule = data?.rule;
  return (
    <>
      {head(data && <Btn kind="primary" onClick={() => show("needs")}>{rule ? "Change requirements" : "Set requirements"}</Btn>)}
      <FilterBar><Filter label="Programme" value={String(prog)} changed={prog !== programmes[0].id} onChange={(v) => { setProg(Number(v)); show(null); }} options={programmes.map((p) => ({ value: String(p.id), label: p.label }))} /></FilterBar>
      {error ? <Note ok={false}>{error}</Note> : !data ? <Loading /> : <>
        {rule ? <FactsRow facts={[["Degree as printed", rule.degree_title], ["Total credits", rule.total_credits], ["Minimum CGPA", rule.min_cgpa], ["Open backlogs", rule.no_backlogs ? "Not allowed" : "Allowed"], ["Compulsory courses", rule.core_mandatory ? "All outside elective groups" : "Only those listed"]]} /> : <p>No requirements set for this programme yet.</p>}
        {msg && !panel && <div className="mt-4">{note}</div>}
        <PartList title="Credit categories" button={<Btn icon="plus" onClick={() => show("category")}>Add category</Btn>} columns={["Category", "Credits needed", "Counts"]} pending={pending} empty="None. Only the total counts."
          rows={data.categories.map((c) => ({ key: c.id, name: c.name, cells: [num(c.min_credits), c.match === "kinds" ? c.kinds.map((k) => KINDS[k] ?? k).join(", ") : MATCH[c.match as Match]?.[0] ?? c.match], remove: () => act(() => removeRulePart("graduation_rule_category", c.id)) }))} />
        <PartList title="Compulsory courses" button={<Btn icon="plus" onClick={() => show("course")}>Add course</Btn>} columns={["Course", "Name"]} pending={pending} empty={rule?.core_mandatory !== false ? "Every course outside an elective group is compulsory. Add more here if needed." : "No course is compulsory yet."}
          rows={data.courses.map((c) => ({ key: c.id, name: c.code, cells: [c.name], remove: () => act(() => removeRulePart("graduation_rule_course", c.id)) }))} />
        <PartList title="Other conditions" button={<Btn icon="plus" onClick={() => show("extra")}>Add condition</Btn>} columns={["Condition"]} pending={pending} empty="None"
          rows={data.extras.map((x) => ({ key: x.id, name: x.label, cells: [], remove: () => act(() => removeRulePart("graduation_rule_extra", x.id)) }))} />
      </>}
      <SidePanel open={!!panel && !!data} onClose={close} title={panel ? TITLE[panel] : ""}>
        {panel === "needs" && data && <RuleForm key={prog} rule={data.rule} pending={pending} note={note} onSave={(x) => act(() => saveRule(prog, x))} />}
        {panel === "category" && <CategoryForm pending={pending} note={note} onAdd={(x) => act(() => addCategory(prog, x), close)} />}
        {panel === "course" && <CourseForm courses={courses} pending={pending} note={note} onAdd={(id) => act(() => addRuleCourse(prog, id), close)} />}
        {panel === "extra" && <ExtraForm pending={pending} note={note} onAdd={(l) => act(() => addExtra(prog, l), close)} />}
      </SidePanel>
    </>
  );
}
type P = { pending: boolean; note: React.ReactNode };

function RuleForm({ rule, pending, note, onSave }: P & { rule: RuleSet["rule"]; onSave: (x: { degreeTitle: string; totalCredits: string; minCgpa: string; noBacklogs: boolean; coreMandatory: boolean }) => void }) {
  const [title, setTitle] = useState(rule?.degree_title ?? ""), [total, setTotal] = useState(rule?.total_credits != null ? String(rule.total_credits) : ""), [cgpa, setCgpa] = useState(rule?.min_cgpa != null ? String(rule.min_cgpa) : "");
  const [nb, setNb] = useState(rule?.no_backlogs ?? true), [cm, setCm] = useState(rule?.core_mandatory ?? true);
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); onSave({ degreeTitle: title, totalCredits: total, minCgpa: cgpa, noBacklogs: nb, coreMandatory: cm }); }}>
      <Fld label="Degree as printed" htmlFor="gr-t"><Input id="gr-t" placeholder="Bachelor of Technology in Computer Science" value={title} onChange={(e) => setTitle(e.target.value)} /></Fld>
      <div className="grid grid-cols-2 gap-3">
        <Fld label="Total credits" htmlFor="gr-c"><Input id="gr-c" inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} /></Fld>
        <Fld label="Minimum CGPA" htmlFor="gr-g"><Input id="gr-g" inputMode="decimal" value={cgpa} onChange={(e) => setCgpa(e.target.value)} /></Fld>
      </div>
      <Checkbox label="No open backlogs" checked={nb} onChange={(e) => setNb(e.target.checked)} />
      <Checkbox label="Every course outside an elective group is compulsory" checked={cm} onChange={(e) => setCm(e.target.checked)} />
      <SaveBtn pending={pending}>Save</SaveBtn>
      {note}
    </form>
  );
}

function CategoryForm({ pending, note, onAdd }: P & { onAdd: (x: { name: string; match: Match; kinds: string[]; minCredits: string }) => void }) {
  const [name, setName] = useState(""), [min, setMin] = useState("");
  const [match, setMatch] = useState<Match>("kinds");
  const [kinds, setKinds] = useState<string[]>(["core"]);
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); onAdd({ name, match, kinds, minCredits: min }); }}>
      <Fld label="Name" htmlFor="gc-n"><Input id="gc-n" required value={name} onChange={(e) => setName(e.target.value)} /></Fld>
      <Fld label="Credits needed" htmlFor="gc-c"><Input id="gc-c" inputMode="decimal" className="w-28!" value={min} onChange={(e) => setMin(e.target.value)} /></Fld>
      <fieldset><legend className="ct-label mb-3">What counts</legend><div className="flex flex-col gap-2.5">{(Object.keys(MATCH) as Match[]).map((k) => <Radio key={k} name="gc-m" label={MATCH[k][0]} help={MATCH[k][1] || undefined} checked={match === k} onChange={() => setMatch(k)} />)}</div></fieldset>
      {match === "kinds" && <fieldset><legend className="ct-label mb-3">Course types</legend><div className="grid grid-cols-2 gap-2.5">{Object.entries(KINDS).map(([k, l]) => <Checkbox key={k} label={l} checked={kinds.includes(k)} onChange={(e) => setKinds(e.target.checked ? [...kinds, k] : kinds.filter((x) => x !== k))} />)}</div></fieldset>}
      <SaveBtn pending={pending}>Add category</SaveBtn>
      {note}
    </form>
  );
}
function CourseForm({ courses, pending, note, onAdd }: P & { courses: Opt[]; onAdd: (id: number) => void }) {
  const [id, setId] = useState(0);
  return <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); if (id) onAdd(id); }}><CourseField label="Course" courses={courses} onChange={setId} /><SaveBtn pending={pending} disabled={!id}>Add course</SaveBtn>{note}</form>;
}
function ExtraForm({ pending, note, onAdd }: P & { onAdd: (label: string) => void }) {
  const [label, setLabel] = useState("");
  return <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); onAdd(label); }}><Fld label="Condition" htmlFor="gx-l" hint="Recorded for each student in Degree audit"><Input id="gx-l" required placeholder="Internship" value={label} onChange={(e) => setLabel(e.target.value)} /></Fld><SaveBtn pending={pending} disabled={!label.trim()}>Add condition</SaveBtn>{note}</form>;
}
