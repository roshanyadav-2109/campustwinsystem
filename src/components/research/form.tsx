"use client";
// Adding or changing one research record (1117). The boxes follow what is being added; colleagues of the institution are picked by
// name, so the same work is never typed twice.
import { useState } from "react";
import { saveResearch, setResearchProof, signResearchUpload } from "@/app/dashboard/research/actions";
import type { useAct } from "@/components/student/records";
import { Btn, Fld, IconBtn, Input, Note, Select } from "@/ui/parts";
import { Checkbox, StateButton } from "@/ui/kit";
import { DATE, INDEX, KIND, LEVEL, NUMBER, PLACE, STAGES, STATUS, SUB, type Item, type Kind, type Setup } from "./types";

const SUBS: Partial<Record<Kind, { label: string; keys: string[] }>> = {
  publication: { label: "Type of publication", keys: ["journal", "conference", "chapter", "book"] },
  project: { label: "Paid by", keys: ["government", "other_agency"] },
  scholar: { label: "Mode", keys: ["full_time", "part_time"] },
};

export async function sendProof(id: number, file: File) {
  const s = await signResearchUpload(id, file.type, file.size);
  if (!s.ok) return s;
  const put = await fetch(s.uploadUrl, { method: "PUT", body: file, headers: { "Content-Type": file.type } }).catch(() => null);
  if (!put?.ok) return { ok: false as const, error: "The file did not upload. Open the record and add it again." };
  return setResearchProof(id, s.key);
}

export function ResearchForm({ item, setup, act, onSaved }: { item: Item | null; setup: Setup; act: ReturnType<typeof useAct>; onSaved: () => void }) {
  const [kind, setKind] = useState<Kind>(item?.kind ?? "publication");
  const [f, setF] = useState({ sub: item?.sub ?? "", title: item?.title ?? "", place: item?.place ?? "", on_date: item?.on_date ?? "", ends_on: item?.ends_on ?? "", status: item?.status ?? "", doi: item?.doi ?? "", issn: item?.issn ?? "", isbn: item?.isbn ?? "",
    number: item?.number ?? "", level: item?.level ?? "", amount: item?.amount != null ? String(item.amount) : "", scholar_name: item?.scholar_name ?? "", link: item?.link ?? "", department_id: String(item?.department_id ?? setup.department ?? "") });
  const [indexing, setIndexing] = useState<string[]>(item?.indexing ?? []);
  const meName = setup.staff.find((s) => s.id === setup.me)?.name ?? "You";
  const [people, setPeople] = useState(item?.people ?? [{ staff_id: setup.me as number | null, name: meName, role: "lead" }]);
  const [outside, setOutside] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const put = (x: Partial<typeof f>) => { act.setProblem(null); setF((v) => ({ ...v, ...x })); };
  const box = (key: keyof typeof f, label: string, more: React.ComponentProps<typeof Input> = {}, hint?: string) => (
    <Fld label={label} htmlFor={`rs-${key}`} hint={hint}><Input id={`rs-${key}`} value={f[key]} onChange={(e) => put({ [key]: e.target.value })} {...more} /></Fld>
  );
  const pick = (key: "sub" | "status" | "level", label: string, keys: string[], words: Record<string, string>, required = true) => (
    <Fld label={label} htmlFor={`rs-${key}`}><Select id={`rs-${key}`} required={required} value={f[key]} onChange={(e) => put({ [key]: e.target.value })}><option value="">Choose</option>{keys.map((k) => <option key={k} value={k}>{words[k]}</option>)}</Select></Fld>
  );
  const money = kind === "project" || kind === "consultancy", sub = SUBS[kind], stages = STAGES[kind];
  const save = () => act.run(async () => {
    const r = await saveResearch(item?.id ?? null, { ...f, kind, indexing, people });
    if (!r.ok || !file || !r.id) return r;
    const p = await sendProof(r.id, file);
    return p.ok ? r : { ok: true, message: `Saved, but without the proof. ${p.error}` };
  }, onSaved);
  const who = { publication: "Authors, in order", patent: "Inventors", project: "Team", consultancy: "Team", award: "Received by", scholar: "Guides" }[kind];
  return (
    <form noValidate className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); save(); }}>
      {!item && <Fld label="What are you adding" htmlFor="rs-kind"><Select id="rs-kind" value={kind} onChange={(e) => { setKind(e.target.value as Kind); put({ sub: "", status: "" }); }}>{(Object.keys(KIND) as Kind[]).map((k) => <option key={k} value={k}>{KIND[k]}</option>)}</Select></Fld>}
      {sub && pick("sub", sub.label, sub.keys, SUB)}
      {kind === "scholar" && box("scholar_name", "Scholar's name", { required: true, maxLength: 120 })}
      {box("title", kind === "scholar" ? "Research topic" : "Title", { required: true, maxLength: 500 })}
      {box("place", PLACE[kind], { required: !["patent", "scholar"].includes(kind), maxLength: 300 })}
      {stages && pick("status", "Stage", stages, STATUS)}
      <div className="grid gap-3 sm:grid-cols-2">
        {box("on_date", DATE[kind], { type: "date", required: true })}
        {(money || (kind === "scholar" && f.status === "awarded")) && box("ends_on", kind === "scholar" ? "PhD awarded on" : "Ends on", { type: "date", required: kind === "scholar" })}
      </div>
      {money && box("amount", "Amount in rupees", { required: true, inputMode: "decimal", onChange: (e) => put({ amount: e.target.value.replace(/[^\d.]/g, "") }) }, "Seen only by your team, the research cell and the IQAC.")}
      {kind === "publication" && <>
        {f.sub !== "book" && box("doi", "DOI", { maxLength: 200, placeholder: "10.1000/182" })}
        <div className="grid gap-3 sm:grid-cols-2">{(f.sub === "journal" || f.sub === "conference" || !f.sub) && box("issn", "ISSN", { maxLength: 20 })}{f.sub !== "journal" && box("isbn", "ISBN", { maxLength: 20 })}</div>
        <fieldset><legend className="kc-label mb-1">Indexed in</legend><div className="grid grid-cols-2 gap-x-4 gap-y-2">{Object.entries(INDEX).map(([k, v]) => <Checkbox key={k} label={v} checked={indexing.includes(k)} onChange={(e) => setIndexing(e.target.checked ? [...indexing, k] : indexing.filter((x) => x !== k))} />)}</div></fieldset>
      </>}
      {NUMBER[kind] && box("number", NUMBER[kind], { maxLength: 80 })}
      {kind === "award" && pick("level", "Level", Object.keys(LEVEL), LEVEL, false)}
      <section>
        <h3 className="kc-label mb-1">{who}</h3>
        <ul className="mb-2 flex flex-col gap-1">{people.map((p, i) => (
          <li key={`${p.staff_id}-${p.name}`} className="flex min-h-11 items-center gap-2"><span className="min-w-0 flex-1">{p.name}</span>
            {money && <Select aria-label={`${p.name}'s part`} className="w-44!" value={p.role === "lead" ? "lead" : "member"} onChange={(e) => setPeople(people.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)))}><option value="lead">Principal investigator</option><option value="member">Team member</option></Select>}
            {kind === "scholar" && <Select aria-label={`${p.name}'s part`} className="w-32!" value={p.role === "co_guide" ? "co_guide" : "guide"} onChange={(e) => setPeople(people.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)))}><option value="guide">Guide</option><option value="co_guide">Co-guide</option></Select>}
            {p.staff_id !== setup.me && <IconBtn icon="trash" label={`Remove ${p.name}`} onClick={() => setPeople(people.filter((_, j) => j !== i))} />}
          </li>
        ))}</ul>
        <div className="grid gap-3">
          <Fld label="Add a colleague" htmlFor="rs-staff"><Select id="rs-staff" value="" onChange={(e) => { const s = setup.staff.find((x) => x.id === Number(e.target.value)); if (s) setPeople([...people, { staff_id: s.id, name: s.name, role: "member" }]); }}>
            <option value="">Choose</option>{setup.staff.filter((s) => !people.some((p) => p.staff_id === s.id)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Fld>
          <Fld label="Add someone from outside" htmlFor="rs-out"><div className="flex gap-2"><Input id="rs-out" maxLength={120} value={outside} onChange={(e) => setOutside(e.target.value)} /><Btn disabled={!outside.trim()} onClick={() => { setPeople([...people, { staff_id: null, name: outside.trim(), role: "member" }]); setOutside(""); }}>Add</Btn></div></Fld>
        </div>
      </section>
      <Fld label="Department" htmlFor="rs-dept"><Select id="rs-dept" required value={f.department_id} onChange={(e) => put({ department_id: e.target.value })}><option value="">Choose</option>{setup.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Fld>
      {box("link", "Link", { inputMode: "url", placeholder: "https://", maxLength: 500 })}
      <Fld label={item?.has_proof ? "New proof" : "Proof"} htmlFor="rs-file" hint="First page, certificate or sanction letter. PDF, JPG or PNG."><Input id="rs-file" type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Fld>
      {act.problem && <Note ok={false}>{act.problem}</Note>}
      <StateButton type="submit" state={act.pending ? "working" : "ready"} ready="Save" working="Saving" done="Saved" />
    </form>
  );
}
