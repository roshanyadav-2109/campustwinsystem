"use client";
// Research (1117): a teacher's own records; for a Head of Department, dean, the research cell and the IQAC also the others', what
// waits to be confirmed, and the counts by year that NAAC and NIRF ask for. A record opens at the side.
import { useState } from "react";
import { decideResearch, removeResearch, researchProofLink, setResearchCell } from "@/app/dashboard/research/actions";
import { saveCsv } from "@/components/accreditation/csv";
import { day, money, Notice, openLink, Records, State, useAct } from "@/components/student/records";
import { Btn, Filter, FilterBar, Fld, IconBtn, Note, PageHead, Select, Textarea } from "@/ui/parts";
import { ConfirmDialog, FactsTable, Insight, InsightRow, SidePanel } from "@/ui/kit";
import { ResearchForm, sendProof } from "./form";
import { DATE, INDEX, KIND, LEVEL, NUMBER, nameOf, PLACE, ROLE, STATUS, SUB, typeOf, type Count, type Item, type Kind, type Setup } from "./types";
import { StaffName } from "@/ui/student-name";

type View = "mine" | "others" | "counts";
const people = (r: Item) => r.people.map((p) => (ROLE[p.role] && r.people.length > 1 ? `${p.name} (${ROLE[p.role]})` : p.name)).join(", ");

export function Research({ setup, mine, others, calendar, academic }: { setup: Setup; mine: Item[]; others: Item[] | null; calendar: Count[]; academic: Count[] }) {
  const act = useAct();
  const waiting = (others ?? []).filter((r) => r.can_decide && r.state === "waiting").length;
  const [view, setView] = useState<View>(others && (waiting || !mine.length) ? "others" : "mine");
  const [open, setOpen] = useState<string | null>(null); // a record, "add", "cell" or "edit<id>"
  const [tick, setTick] = useState<Set<string>>(new Set());
  const [gone, setGone] = useState(false);
  const [back, setBack] = useState<string | null>(null); // the reason while sending back
  const show = (k: string | null) => { if (act.pending) return; act.setProblem(null); setBack(null); setGone(false); setOpen(k); };
  const rows = view === "others" ? others ?? [] : mine;
  const all = [...mine, ...(others ?? [])];
  const now = all.find((r) => String(r.id) === open), edit = open?.startsWith("edit") ? all.find((r) => `edit${r.id}` === open) : undefined;
  const years = [...new Set(rows.map((r) => r.on_date.slice(0, 4)))].sort().reverse();
  const depts = [...new Set(rows.map((r) => r.department).filter((d): d is string => !!d))].sort();
  const state = (r: Item) => (r.state === "confirmed" ? <State kind="ok" word="Confirmed" full /> : r.state === "returned" ? <State kind="act" word="Sent back" /> : <State kind="word" word="Waiting" />);
  const decide = (ids: number[], yes: boolean, note = "", after?: () => void) => act.run(() => decideResearch(ids, yes, note), () => { setTick(new Set()); after?.(); });
  const download = () => {
    const cash = rows.some((r) => r.money && (r.kind === "project" || r.kind === "consultancy"));
    saveCsv("Research records.csv", ["Type", "Title", "Scholar", "People", "Department", "Journal, agency or body", "Date", "End", "Stage", "DOI", "ISSN", "ISBN", "Indexed in", "Number", "Level", "Link", ...(cash ? ["Amount"] : []), "State"],
      rows.map((r) => [r.kind === "publication" ? typeOf(r) : `${KIND[r.kind]}${r.sub ? `, ${SUB[r.sub]}` : ""}`, r.title, r.scholar_name, people(r), r.department, r.place, r.on_date, r.ends_on, r.status && STATUS[r.status], r.doi, r.issn, r.isbn, r.indexing.map((x) => INDEX[x]).join("; "), r.number, r.level && LEVEL[r.level], r.link,
        ...(cash ? [r.money ? r.amount : ""] : []), { waiting: "Waiting", confirmed: "Confirmed", returned: "Sent back" }[r.state]]));
  };
  const whose = others ? <Filter label="Show" value={view} onChange={(v) => { show(null); setTick(new Set()); setView(v as View); }} options={[{ value: "mine", label: "Mine" }, { value: "others", label: `${setup.all ? "Everyone" : "My department"}${waiting ? ` (${waiting} to confirm)` : ""}` }, { value: "counts", label: "Counts by year" }]} /> : undefined;
  return (
    <div>
      <PageHead title="Research">
        {setup.can_cell && <Btn onClick={() => show("cell")}>Research cell</Btn>}
        <Btn kind="primary" icon="new" onClick={() => show("add")}>Add research</Btn>
      </PageHead>
      {view === "counts" ? <Counts calendar={calendar} academic={academic} cash={setup.money} whose={whose} /> : (
        <Records key={view} title={view === "mine" ? "My research" : "Research"} rows={rows} rowKey={(r) => String(r.id)} name={nameOf} page={25} none={view === "mine" ? "You have not added any research yet" : "No research records yet"} open={open} onOpen={show}
          first={whose}
          right={rows.length > 0 && <Btn icon="download" onClick={download}>Download</Btn>}
          filters={[
            { key: "k", label: "Type", all: "All types", options: (Object.keys(KIND) as Kind[]).filter((k) => rows.some((r) => r.kind === k)).map((k) => ({ value: k, label: KIND[k] })), test: (r, v) => r.kind === v },
            { key: "y", label: "Year", all: "All years", options: years.map((y) => ({ value: y, label: y })), test: (r, v) => r.on_date.startsWith(v) },
            { key: "s", label: "State", all: "All", options: [{ value: "waiting", label: "Waiting" }, { value: "confirmed", label: "Confirmed" }, { value: "returned", label: "Sent back" }], test: (r, v) => r.state === v },
            ...(depts.length > 1 ? [{ key: "d", label: "Department", all: "All departments", options: depts.map((d) => ({ value: d, label: d })), test: (r: Item, v: string) => r.department === v }] : []),
          ]}
          tick={view === "others" ? { can: (r) => r.can_decide && r.state === "waiting", on: tick, set: setTick } : undefined}
          bar={tick.size > 0 && <div className="mb-4 flex flex-wrap items-center gap-3"><span>{tick.size} chosen</span><Btn kind="primary" disabled={act.pending} onClick={() => decide([...tick].map(Number), true)}>Confirm {tick.size}</Btn><Btn onClick={() => setTick(new Set())}>Cancel</Btn>{act.problem && <Note ok={false}>{act.problem}</Note>}</div>}
          cols={[
            { head: "Title", cell: (r) => <span className="line-clamp-2">{r.kind === "scholar" ? `${r.scholar_name}: ${r.title}` : r.title}</span>, lead: true },
            { head: "Type", cell: typeOf, width: "14%" },
            ...(view === "others" ? [{ head: "People", cell: (r: Item) => <span className="line-clamp-2">{people(r)}</span>, width: "22%" }] : [{ head: "Where", cell: (r: Item) => <span className="line-clamp-2">{r.place}</span>, width: "22%" }]),
            { head: "Date", cell: (r) => <span className="whitespace-nowrap">{day(r.on_date)}</span>, width: "15%" },
            { head: "State", cell: state, width: "13%" },
          ]} />
      )}
      <SidePanel open={!!now} title={now ? nameOf(now) : ""} onClose={() => show(null)} foot={now && (now.can_change || now.can_decide) ? (
        <div className="flex flex-wrap gap-2">
          {now.can_decide && now.state !== "confirmed" && back === null && <Btn kind="primary" disabled={act.pending} onClick={() => decide([now.id], true)}>Confirm</Btn>}
          {now.can_decide && back === null && now.state !== "returned" && <Btn disabled={act.pending} onClick={() => setBack("")}>Send back</Btn>}
          {now.can_change && <Btn disabled={act.pending} onClick={() => show(`edit${now.id}`)}>Change</Btn>}
          {now.can_change && now.mine && now.state !== "confirmed" && <Btn kind="danger" icon="trash" disabled={act.pending} onClick={() => setGone(true)}>Remove</Btn>}
        </div>) : undefined}>
        {now && (
          <div className="flex flex-col gap-5">
            {now.state === "returned" && now.note && <Note ok={false}>{now.note}</Note>}
            <FactsTable facts={[["State", state(now)], ["Type", now.kind !== "publication" && now.sub ? `${KIND[now.kind]}, ${SUB[now.sub].toLowerCase()}` : typeOf(now)], [now.kind === "scholar" ? "Research topic" : "Title", now.title], [PLACE[now.kind], now.place],
              [{ publication: "Authors", patent: "Inventors", project: "Team", consultancy: "Team", award: "Received by", scholar: "Guide" }[now.kind], now.people.map((p, i) => <span key={i} className="block py-0.5">{p.staff_id ? <StaffName id={p.staff_id} name={p.name} size={24}>{ROLE[p.role] && now.people.length > 1 ? `${p.name} (${ROLE[p.role]})` : p.name}</StaffName> : ROLE[p.role] && now.people.length > 1 ? `${p.name} (${ROLE[p.role]})` : p.name}</span>)], ["Department", now.department], ["Stage", now.status && STATUS[now.status]],
              [DATE[now.kind], day(now.on_date)], [now.kind === "scholar" ? "PhD awarded on" : "Ends on", now.ends_on && day(now.ends_on)], ["Amount", now.amount != null && money(now.amount)],
              ["DOI", now.doi && <a href={`https://doi.org/${now.doi}`} target="_blank" rel="noopener noreferrer" className="underline underline-offset-[3px]">{now.doi}</a>], ["ISSN", now.issn], ["ISBN", now.isbn], ["Indexed in", now.indexing.map((x) => INDEX[x]).join(", ")],
              [NUMBER[now.kind], now.number], ["Level", now.level && LEVEL[now.level]], ["Link", now.link && <a href={now.link} target="_blank" rel="noopener noreferrer" className="break-all underline underline-offset-[3px]">{now.link}</a>],
              ["Proof", now.has_proof ? (now.money || !["project", "consultancy"].includes(now.kind) ? <button type="button" className="underline underline-offset-[3px]" disabled={act.pending} onClick={() => act.make(() => openLink(() => researchProofLink(now.id)))}>Open</button> : "Added") : "Not added"],
              ["Added by", !now.mine && now.entered && <StaffName key="e" id={now.entered_id} name={now.entered} />], [now.state === "returned" ? "Sent back by" : "Confirmed by", now.state !== "waiting" && now.decided && <StaffName key="d" id={now.decided_id} name={now.decided} />]]} />
            {now.mine && !now.has_proof && (
              <label className="ct-btn w-fit cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--k-ink)]">{act.pending ? "Working" : "Add the proof"}
                <input type="file" className="sr-only" accept="application/pdf,image/jpeg,image/png" disabled={act.pending} onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ""; if (x) act.run(() => sendProof(now.id, x)); }} /></label>
            )}
            {back !== null && (
              <form noValidate className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); decide([now.id], false, back, () => setBack(null)); }}>
                <Fld label="What needs changing" htmlFor="rs-back"><Textarea required id="rs-back" rows={3} maxLength={300} value={back} onChange={(e) => setBack(e.target.value)} /></Fld>
                <div className="flex gap-2"><Btn type="submit" kind="primary" disabled={act.pending || !back.trim()}>Send back</Btn><Btn onClick={() => setBack(null)}>Cancel</Btn></div>
              </form>
            )}
            {act.problem && !gone && <Note ok={false}>{act.problem}</Note>}
          </div>
        )}
      </SidePanel>
      <ConfirmDialog open={gone && !!now} title="Remove this record?" confirm="Remove" busy={act.pending} error={act.problem} onClose={() => setGone(false)} onConfirm={() => now && act.run(() => removeResearch(now.id), () => { setGone(false); setOpen(null); })} />
      <SidePanel open={open === "add" || !!edit} title={edit ? "Change the record" : "Add research"} onClose={() => show(null)}>
        {(open === "add" || edit) && <ResearchForm key={open} item={edit ?? null} setup={setup} act={act} onSaved={() => { setOpen(null); setView("mine"); }} />}
      </SidePanel>
      <SidePanel open={open === "cell"} title="Research cell" onClose={() => show(null)}>
        {open === "cell" && (
          <div className="flex flex-col gap-5">
            <p>They confirm every record and see project amounts.</p>
            {setup.cell.length > 0 && <ul className="flex flex-col gap-1">{setup.cell.map((id) => { const name = setup.staff.find((s) => s.id === id)?.name ?? "Left the institution"; return <li key={id} className="flex min-h-11 items-center gap-2"><span className="flex-1">{name}</span><IconBtn icon="trash" label={`Remove ${name}`} disabled={act.pending} onClick={() => act.run(() => setResearchCell(id, false))} /></li>; })}</ul>}
            <Fld label="Add a teacher" htmlFor="rs-cell"><Select id="rs-cell" value="" disabled={act.pending} onChange={(e) => { const id = Number(e.target.value); if (id) act.run(() => setResearchCell(id, true)); }}><option value="">Choose</option>{setup.staff.filter((s) => !setup.cell.includes(s.id)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Fld>
            {act.problem && <Note ok={false}>{act.problem}</Note>}
          </div>
        )}
      </SidePanel>
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

/** Confirmed records by year and department. */
function Counts({ calendar, academic, cash, whose }: { calendar: Count[]; academic: Count[]; cash: boolean; whose?: React.ReactNode }) {
  const [by, setBy] = useState("calendar");
  const list = by === "calendar" ? calendar : academic;
  const years = [...new Set(list.map((r) => r.year))].sort().reverse().slice(0, 5);
  const [picked, setYear] = useState("");
  const year = years.includes(picked) ? picked : "";
  const rows = list.filter((r) => !year || r.year === year);
  const n = (k: Kind, test: (r: Count) => boolean = () => true) => rows.filter((r) => r.kind === k && test(r)).reduce((a, r) => a + r.records, 0);
  const sum = (k: Kind) => rows.filter((r) => r.kind === k).reduce((a, r) => a + Number(r.amount ?? 0), 0);
  const what = (r: Count) => (r.kind === "publication" && r.sub ? SUB[r.sub] : r.sub ? `${KIND[r.kind]}, ${(SUB[r.sub] ?? STATUS[r.sub] ?? r.sub).toLowerCase()}` : KIND[r.kind]);
  if (!calendar.length) return <div><FilterBar label="Counts">{whose}</FilterBar><p>Nothing is confirmed yet. Only confirmed records are counted.</p></div>;
  return (
    <div className="space-y-6">
      <InsightRow>
        <Insight title="Publications" figure={n("publication")} word={`${rows.filter((r) => r.kind === "publication").reduce((a, r) => a + r.indexed, 0)} in Scopus, Web of Science or UGC-CARE`} />
        <Insight title="Patents granted" figure={n("patent", (r) => r.sub === "granted")} word={`${n("patent")} in all`} />
        <Insight title="Funded projects" figure={n("project")} word={cash ? money(sum("project")) : undefined} />
        <Insight title="PhDs awarded" figure={n("scholar", (r) => r.sub === "awarded")} word={`${n("scholar", (r) => r.sub !== "awarded" && r.sub !== "left")} working`} />
      </InsightRow>
      <FilterBar label="Counts" clear={year || by !== "calendar" ? () => { setYear(""); setBy("calendar"); } : null}
        right={<Btn icon="download" onClick={() => saveCsv(`Research counts by ${by} year.csv`, ["Year", "Type", "Department", "Records", "Scopus, Web of Science or UGC-CARE", ...(cash ? ["Amount"] : [])], rows.map((r) => [r.year, what(r), r.department, r.records, r.kind === "publication" ? r.indexed : "", ...(cash ? [r.amount] : [])]))}>Download</Btn>}>
        {whose}
        <Filter label="Count by" value={by} changed={by !== "calendar"} onChange={(v) => { setBy(v); setYear(""); }} options={[{ value: "calendar", label: "Calendar year" }, { value: "academic", label: "Academic year" }]} />
        <Filter label="Year" value={year} changed={!!year} onChange={setYear} options={[{ value: "", label: "All years" }, ...years.map((y) => ({ value: y, label: y }))]} />
      </FilterBar>
      <Records title="Counts" rows={rows} rowKey={(r) => `${r.year}-${r.kind}-${r.sub}-${r.department}`} name={what} page={40} none="Nothing confirmed for this year"
        cols={[{ head: "Year", cell: (r) => r.year, width: "12%" }, { head: "Type", cell: what, lead: true }, { head: "Department", cell: (r) => r.department, width: "28%" }, { head: "Records", cell: (r) => r.records, width: "12%" },
          ...(cash ? [{ head: "Amount", cell: (r: Count) => (r.amount != null ? money(r.amount) : ""), width: "16%" }] : [])]} />
    </div>
  );
}
