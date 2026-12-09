"use client";
import { useEffect, useState, useTransition } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { Note } from "@/components/graduation/bits";
import type { Opt } from "@/components/graduation/staff-graduation";
import { loadRules, saveRule, addCategory, removeRulePart, addRuleCourse, addExtra, type RuleSet } from "@/app/dashboard/graduation/actions";

const KINDS = [["core", "Core"], ["elective", "Elective"], ["lab", "Lab"], ["project", "Project"], ["aec", "AEC"], ["sec", "SEC"], ["vac", "VAC"]] as const;
const MATCH: Record<string, string> = { kinds: "Course types in the programme", open: "Open electives (outside the programme, or offered in as open)", mooc: "MOOC credits (SWAYAM, NPTEL and others, approved)" };
type Res = { ok: true; message?: string } | { ok: false; error: string };

// What a programme needs for the degree.
export function RulesPanel({ programmes, courses }: { programmes: Opt[]; courses: Opt[] }) {
  const [prog, setProg] = useState<number>(programmes[0]?.id ?? 0);
  const [data, setData] = useState<RuleSet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const reload = (p = prog) => start(async () => { const r = await loadRules(p); if (r.ok) { setData(r); setError(null); } else setError(r.error); });
  useEffect(() => { if (prog) reload(prog); }, [prog]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = (f: () => Promise<Res>) => start(async () => { const r = await f(); setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error }); if (r.ok) { const x = await loadRules(prog); if (x.ok) setData(x); } });

  if (!programmes.length) return <Note>Add programmes first (Settings, Programmes and courses).</Note>;
  return (
    <div className="space-y-4">
      <label className="block max-w-md"><span className="t-label mb-1.5 block">Programme</span>
        <Select required value={prog} onChange={(e) => setProg(Number(e.target.value))}>{programmes.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</Select></label>
      {error && <Note tone="bad">{error}</Note>}
      {data && (
        <>
          <RuleForm key={prog} rule={data.rule} pending={pending} onSave={(x) => act(() => saveRule(prog, x))} />
          <Card><CardHeader title="Credit categories" /><CardBody className="space-y-3 text-[13.5px]">
            {data.categories.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-hair pb-2">
                <span><span className="font-medium">{c.name}</span>: at least {c.min_credits} credits; {c.match === "kinds" ? `course types ${c.kinds.join(", ")}` : MATCH[c.match]}</span>
                <Button size="sm" variant="ghost" disabled={pending} onClick={() => act(() => removeRulePart("graduation_rule_category", c.id))}>Remove</Button>
              </div>
            ))}
            {!data.categories.length && <p className="text-ink-500">No categories: only the total counts.</p>}
            <CategoryForm pending={pending} onAdd={(x) => act(() => addCategory(prog, x))} />
          </CardBody></Card>
          <Card><CardHeader title="Compulsory courses" /><CardBody className="space-y-3 text-[13.5px]">
            <p className="text-ink-500">{data.rule?.core_mandatory !== false ? "Every course of the programme outside an elective group is compulsory." : "Only the courses listed here are compulsory."} Add more here.</p>
            {data.courses.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-2 border-b border-hair pb-2"><span>{c.code} {c.name}</span>
                <Button size="sm" variant="ghost" disabled={pending} onClick={() => act(() => removeRulePart("graduation_rule_course", c.id))}>Remove</Button></div>
            ))}
            <CoursePicker courses={courses} pending={pending} onAdd={(id) => act(() => addRuleCourse(prog, id))} />
          </CardBody></Card>
          <Card><CardHeader title="Other conditions" /><CardBody className="space-y-3 text-[13.5px]">
            <p className="text-ink-500">Recorded per student on the Degree audit tab (internship done, project accepted...).</p>
            {data.extras.map((x) => (
              <div key={x.id} className="flex items-center justify-between gap-2 border-b border-hair pb-2"><span>{x.label}</span>
                <Button size="sm" variant="ghost" disabled={pending} onClick={() => act(() => removeRulePart("graduation_rule_extra", x.id))}>Remove</Button></div>
            ))}
            <ExtraAdd pending={pending} onAdd={(l) => act(() => addExtra(prog, l))} />
          </CardBody></Card>
        </>
      )}
      {msg && <p className={msg.ok ? "text-[13px] text-up" : "text-[13px] text-down"}>{msg.text}</p>}
    </div>
  );
}

function RuleForm({ rule, pending, onSave }: { rule: RuleSet["rule"]; pending: boolean; onSave: (x: { degreeTitle: string; totalCredits: string; minCgpa: string; noBacklogs: boolean; coreMandatory: boolean }) => void }) {
  const [title, setTitle] = useState(rule?.degree_title ?? "");
  const [total, setTotal] = useState(rule?.total_credits != null ? String(rule.total_credits) : "");
  const [cgpa, setCgpa] = useState(rule?.min_cgpa != null ? String(rule.min_cgpa) : "");
  const [nb, setNb] = useState(rule?.no_backlogs ?? true);
  const [cm, setCm] = useState(rule?.core_mandatory ?? true);
  return (
    <Card><CardHeader title="Degree requirements" /><CardBody className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block"><span className="t-label mb-1.5 block">Degree as printed</span><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Bachelor of Technology in Computer Science" /></label>
        <label className="block"><span className="t-label mb-1.5 block">Total credits</span><Input inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} placeholder="160" /></label>
        <label className="block"><span className="t-label mb-1.5 block">Minimum CGPA</span><Input inputMode="decimal" value={cgpa} onChange={(e) => setCgpa(e.target.value)} placeholder="5.0" /></label>
      </div>
      <div className="flex flex-wrap gap-4 text-[13px]">
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={nb} onChange={(e) => setNb(e.target.checked)} />No active backlogs</label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={cm} onChange={(e) => setCm(e.target.checked)} />Every course outside an elective group is compulsory</label>
      </div>
      <Button size="sm" disabled={pending} onClick={() => onSave({ degreeTitle: title, totalCredits: total, minCgpa: cgpa, noBacklogs: nb, coreMandatory: cm })}>Save requirements</Button>
    </CardBody></Card>
  );
}

function CategoryForm({ pending, onAdd }: { pending: boolean; onAdd: (x: { name: string; match: "kinds" | "open" | "mooc"; kinds: string[]; minCredits: string }) => void }) {
  const [name, setName] = useState("");
  const [match, setMatch] = useState<"kinds" | "open" | "mooc">("kinds");
  const [kinds, setKinds] = useState<string[]>(["core"]);
  const [min, setMin] = useState("");
  return (
    <div className="space-y-2 border-t border-hair pt-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block"><span className="t-label mb-1.5 block">Name</span><Input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Core" /></label>
        <label className="block"><span className="t-label mb-1.5 block">Counts</span>
          <Select value={match} onChange={(e) => setMatch(e.target.value as typeof match)}>{Object.entries(MATCH).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></label>
        <label className="block w-28"><span className="t-label mb-1.5 block">Credits</span><Input inputMode="decimal" value={min} onChange={(e) => setMin(e.target.value)} /></label>
        <Button size="sm" variant="subtle" disabled={pending} onClick={() => { onAdd({ name, match, kinds, minCredits: min }); setName(""); setMin(""); }}>Add category</Button>
      </div>
      {match === "kinds" && <div className="flex flex-wrap gap-3 text-[13px]">{KINDS.map(([k, l]) => <label key={k} className="flex items-center gap-1"><input type="checkbox" checked={kinds.includes(k)} onChange={(e) => setKinds(e.target.checked ? [...kinds, k] : kinds.filter((x) => x !== k))} />{l}</label>)}</div>}
    </div>
  );
}

function CoursePicker({ courses, pending, onAdd }: { courses: Opt[]; pending: boolean; onAdd: (id: number) => void }) {
  const [q, setQ] = useState("");
  const [id, setId] = useState<number>(0);
  const list = courses.filter((c) => !q.trim() || c.label.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 200);
  return (
    <div className="flex flex-wrap items-end gap-2 border-t border-hair pt-3">
      <label className="block"><span className="t-label mb-1.5 block">Find a course</span><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Code or name" /></label>
      <Select required className="w-72" value={id} onChange={(e) => setId(Number(e.target.value))}><option value={0}>Choose</option>{list.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</Select>
      <Button size="sm" variant="subtle" disabled={pending || !id} onClick={() => onAdd(id)}>Add course</Button>
    </div>
  );
}

function ExtraAdd({ pending, onAdd }: { pending: boolean; onAdd: (label: string) => void }) {
  const [label, setLabel] = useState("");
  return (
    <div className="flex flex-wrap items-end gap-2 border-t border-hair pt-3">
      <label className="block"><span className="t-label mb-1.5 block">Condition</span><Input required value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Internship" /></label>
      <Button size="sm" variant="subtle" disabled={pending || !label.trim()} onClick={() => { onAdd(label); setLabel(""); }}>Add condition</Button>
    </div>
  );
}
