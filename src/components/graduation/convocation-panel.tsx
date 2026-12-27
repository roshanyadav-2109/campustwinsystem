"use client";
// Convocations: the roll of degree takers with seat, class, rank and medal. The next step (add students, make the roll final, mark
// everyone graduated) is the one main button; the rules of the day and new convocations open at the side.
import { StudentName } from "@/ui/student-name";
import { useState } from "react";
import { downloadDegrees } from "@/components/graduation/degree-pdf";
import { onControl } from "@/components/teacher/go-row";
import tb from "@/components/teacher/teacher.module.css";
import { saveCsv } from "@/components/accreditation/csv";
import { day, num } from "@/components/graduation/bits";
import type { Batch } from "@/components/graduation/staff-graduation";
import { Loading, SaveBtn, matches, useDesk, type Act, type Head } from "@/components/graduation/frame";
import { createConvocation, updateConvocation, loadRoll, buildRoll, editEntry, markGraduated, issueDegrees, duplicateDegree, degreePrint, type RollRow, type DegreeCert } from "@/app/dashboard/graduation/actions";
import { Btn, Chip, Empty, Filter, FilterBar, Fld, Input, Note, Select, fmtNum } from "@/ui/parts";
import { Checkbox, ConfirmDialog, FactsRow, FactsTable, OpenButton, SidePanel } from "@/ui/kit";

export type Convocation = { id: number; title: string; held_on: string; venue: string | null; choice_until: string | null; status: "draft" | "final" | "done";
  medals: number; medal_first_attempt: boolean; distinction_cgpa: number; first_cgpa: number; second_cgpa: number };
const ATT: Record<string, string> = { undecided: "Not chosen", in_person: "In person", in_absentia: "In absentia" };
const ROLL = { draft: "Draft", final: "Final", done: "Held, students graduated" };
type Panel = "new" | "add" | "settings" | number | null;

export function ConvocationPanel({ convocations, batches, admin, head }: { convocations: Convocation[]; batches: Batch[]; admin: boolean; head: Head }) {
  const [convId, setConvId] = useState<number>(convocations[0]?.id ?? 0);
  const conv = convocations.find((c) => c.id === convId) ?? convocations[0] ?? null;
  const { data, error, msg, setMsg, pending, act, note } = useDesk<{ rows: RollRow[]; certs: DegreeCert[] }>(async () => (conv ? loadRoll(conv.id) : { ok: true, rows: [], certs: [] }), conv?.id ?? 0, { refreshPage: true });
  const [panel, setPanel] = useState<Panel>(null);
  const [ask, setAsk] = useState<"final" | "graduate" | "issue" | null>(null);
  const [att, setAtt] = useState(""), [q, setQ] = useState("");
  const certs = data?.certs ?? [], graduates = (data?.rows ?? []).filter((r) => r.graduated_at).length;
  const [printing, setPrinting] = useState(false);
  const print = async (list: DegreeCert[], duplicate?: number) => {
    setPrinting(true);
    try { const p = await degreePrint(); if (p) await downloadDegrees(list, { ...p, duplicate, filename: list.length === 1 ? `${list[0].number} ${list[0].snapshot.name}` : `Degree certificates ${conv?.title ?? ""}` }); }
    catch { setMsg({ ok: false, text: "The certificates could not be made. Try again." }); }
    finally { setPrinting(false); }
  };
  const rows = data?.rows ?? [], draft = conv?.status === "draft", final = conv?.status === "final";
  const shown = rows.filter((r) => (!att || r.attendance === att) && matches(q, r.full_name, r.admission_no, r.reg_no));
  const cur = typeof panel === "number" ? rows.find((r) => r.entry_id === panel) : undefined;
  const show = (p: Panel) => { setMsg(null); setPanel(p); };
  const askFor = (a: typeof ask) => { setMsg(null); setAsk(a); };
  const failed = msg && !msg.ok ? msg.text : null;
  const csv = () => saveCsv(`convocation-${conv?.title ?? ""}.csv`, ["Seat", "Name", "Admission no", "Register no", "Programme", "Degree", "Class", "CGPA", "Credits", "Rank", "Medal", "Attendance", "Graduated"],
    rows.map((r) => [r.seat_no ?? "", r.full_name, r.admission_no, r.reg_no ?? "", r.programme_code ?? "", r.degree_title, r.division ?? "", r.cgpa ?? "", r.credits ?? "", r.rank ?? "", r.medal ?? "", ATT[r.attendance] ?? r.attendance, r.graduated_at ? day(r.graduated_at) : ""]));
  return (
    <>
      {head(<>
        {admin && <Btn kind={conv ? "secondary" : "primary"} icon="plus" onClick={() => show("new")}>New convocation</Btn>}
        {rows.length > 0 && <Btn icon="download-simple" onClick={csv}>Download CSV</Btn>}
        {admin && conv && conv.status !== "done" && <Btn onClick={() => show("settings")}>Classes and medals</Btn>}
        {admin && draft && <Btn kind={rows.length ? "secondary" : "primary"} onClick={() => show("add")}>Add students</Btn>}
        {admin && draft && rows.length > 0 && <Btn kind="primary" disabled={pending} onClick={() => askFor("final")}>Make the roll final</Btn>}
        {admin && final && <Btn disabled={pending} onClick={() => act(() => updateConvocation(conv.id, { status: "draft" }))}>Back to draft</Btn>}
        {admin && final && <Btn kind="primary" disabled={pending} onClick={() => askFor("graduate")}>Mark everyone graduated</Btn>}
        {certs.length > 0 && <Btn kind="primary" icon="printer" disabled={printing} onClick={() => print(certs)}>{printing ? "Making" : "Print certificates"}</Btn>}
        {admin && conv?.status === "done" && graduates > certs.length && <Btn kind={certs.length ? "secondary" : "primary"} disabled={pending} onClick={() => askFor("issue")}>Issue certificates</Btn>}
      </>)}
      {!conv ? <Empty icon="calendar" title="No convocation yet" /> : <>
        <FilterBar clear={att || q ? () => { setAtt(""); setQ(""); } : undefined}>
          <Filter label="Convocation" value={String(conv.id)} changed={conv.id !== convocations[0].id} onChange={(v) => { setConvId(Number(v)); show(null); }} options={convocations.map((c) => ({ value: String(c.id), label: `${c.title}, ${day(c.held_on)}` }))} />
          {rows.length > 0 && <><Filter label="Attendance" value={att} changed={!!att} onChange={setAtt} options={[{ value: "", label: "Everyone" }, ...Object.entries(ATT).map(([value, label]) => ({ value, label }))]} />
            <Input type="search" aria-label="Find a student" placeholder="Name or number" className="w-56!" value={q} onChange={(e) => setQ(e.target.value)} /></>}
        </FilterBar>
        {error ? <Note ok={false}>{error}</Note> : !data ? <Loading /> : <>
          <FactsRow facts={[["Date", day(conv.held_on)], ["Venue", conv.venue], ["Roll", ROLL[conv.status]], ["Students choose until", conv.choice_until && day(conv.choice_until)], ["On the roll", fmtNum(rows.length)], ["In person", fmtNum(rows.filter((r) => r.attendance === "in_person").length)],
            ["In absentia", fmtNum(rows.filter((r) => r.attendance === "in_absentia").length)], ["Medals", fmtNum(rows.filter((r) => r.medal).length)], ["Certificates issued", conv.status === "done" && `${fmtNum(certs.length)}/${fmtNum(graduates)}`]]} />
          {msg && !panel && !ask && <div className="mb-4">{note}</div>}
          {!shown.length ? <Empty art="no-results" icon="students" title={rows.length ? "Nobody matches" : "Nobody on the roll yet"} /> : (
            <table className={`kc-stick w-full text-left ${tb.table}`}>
              <thead><tr><th className="w-16 text-center">Seat</th><th>Student</th><th className="max-lg:hidden">Admission no</th><th className="max-lg:hidden">Degree</th><th className="max-lg:hidden">Class</th><th className="text-center max-lg:hidden">CGPA</th><th className="text-center max-lg:hidden">Rank</th><th className="max-lg:hidden">Medal</th><th>Attendance</th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
              <tbody>{shown.map((r) => (
                <tr key={r.entry_id} data-row="" onClick={(e) => { if (!onControl(e) && !window.getSelection()?.toString()) show(r.entry_id); }}>
                  <td className="text-center tabular-nums">{r.seat_no}</td><th scope="row"><StudentName id={r.student_id} name={r.full_name} /></th><td className="whitespace-nowrap max-lg:hidden">{r.admission_no}</td><td className="max-lg:hidden">{r.degree_title}</td><td className="max-lg:hidden">{r.division}</td>
                  <td className="text-center tabular-nums max-lg:hidden">{r.cgpa != null ? num(r.cgpa, 2) : ""}</td><td className="text-center tabular-nums max-lg:hidden">{r.rank}</td><td className="max-lg:hidden">{r.medal}</td>
                  <td>{r.attendance === "undecided" ? <Chip>Not chosen</Chip> : ATT[r.attendance]}</td><td className="kc-go"><OpenButton label={r.full_name} open={panel === r.entry_id} onClick={() => show(r.entry_id)} /></td>
                </tr>))}</tbody>
            </table>
          )}
        </>}
        <ConfirmDialog open={ask === "final"} onClose={() => setAsk(null)} busy={pending} error={failed} title="Make the roll final?" confirm="Make final" keep="Not now" onConfirm={() => act(() => updateConvocation(conv.id, { status: "final" }), () => setAsk(null))}>{fmtNum(rows.length)} on the roll. You can take it back to draft.</ConfirmDialog>
        <ConfirmDialog open={ask === "issue"} onClose={() => setAsk(null)} busy={pending} error={failed} title={`Issue ${fmtNum(graduates - certs.length)} certificates?`} confirm="Issue" keep="Not now" onConfirm={() => act(() => issueDegrees(conv.id), () => setAsk(null))}>Each graduate gets one numbered certificate, as printed on the roll.</ConfirmDialog>
        <ConfirmDialog open={ask === "graduate"} onClose={() => setAsk(null)} busy={pending} error={failed} title={`Mark ${fmtNum(rows.length)} students graduated?`} confirm="Mark graduated" keep="Not now" onConfirm={() => act(() => markGraduated(conv.id), () => setAsk(null))}>They become alumni, left on {day(conv.held_on)}. This cannot be undone here.</ConfirmDialog>
      </>}
      <SidePanel open={panel === "new" || (!!conv && (panel === "add" || panel === "settings")) || !!cur} onClose={() => setPanel(null)} title={panel === "new" ? "New convocation" : panel === "add" ? "Add students" : panel === "settings" ? "Classes and medals" : cur?.full_name ?? "Student"}>
        {panel === "new" && <NewConvocation pending={pending} act={act} note={note} onDone={() => setPanel(null)} />}
        {panel === "add" && conv && <AddStudents conv={conv} batches={batches} pending={pending} act={act} note={note} />}
        {panel === "settings" && conv && <Settings key={conv.id} conv={conv} pending={pending} act={act} note={note} />}
        {cur && <Entry key={cur.entry_id} r={cur} edit={admin && !!draft} cert={certs.find((c) => c.entry_id === cur.entry_id)} admin={admin} print={print} pending={pending} act={act} note={note} onGone={() => setPanel(null)} />}
      </SidePanel>
    </>
  );
}
type Form = { pending: boolean; act: Act; note: React.ReactNode };

function Entry({ r, edit, cert, admin, print, pending, act, note, onGone }: { r: RollRow; edit: boolean; cert?: DegreeCert; admin: boolean; print: (list: DegreeCert[], duplicate?: number) => Promise<void>; onGone: () => void } & Form) {
  const [title, setTitle] = useState(r.degree_title), [division, setDivision] = useState(r.division ?? "");
  const [asking, setAsking] = useState(false);
  return (
    <div className="flex flex-col gap-7">
      <FactsTable facts={[["Seat", r.seat_no], ["Admission no", r.admission_no], ["Register no", r.reg_no], ["Programme", r.programme_code], ["Degree", r.degree_title], ["Class", r.division], ["CGPA", r.cgpa != null ? num(r.cgpa, 2) : null], ["Credits", r.credits != null ? num(r.credits) : null], ["Rank", r.rank], ["Medal", r.medal], ["Attendance", ATT[r.attendance] ?? r.attendance], ["Graduated on", r.graduated_at && day(r.graduated_at)]]} />
      {edit && <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); act(() => editEntry(r.entry_id, title, division)); }}>
        <Fld label="Degree as printed" htmlFor="re-t"><Input id="re-t" required value={title} onChange={(e) => setTitle(e.target.value)} /></Fld>
        <Fld label="Class" htmlFor="re-d"><Input id="re-d" value={division} onChange={(e) => setDivision(e.target.value)} /></Fld>
        <div className="flex flex-wrap gap-2"><SaveBtn pending={pending}>Save</SaveBtn><Btn kind="danger" disabled={pending} onClick={() => setAsking(true)}>Take off the roll</Btn></div>
      </form>}
      {cert && <Certificate cert={cert} admin={admin} print={print} />}
      {note}
      <ConfirmDialog open={asking} onClose={() => setAsking(false)} busy={pending} title={`Take ${r.full_name} off the roll?`} confirm="Take off" onConfirm={() => { setAsking(false); act(() => editEntry(r.entry_id, title, division, true), onGone); }} />
    </div>
  );
}

function Certificate({ cert, admin, print }: { cert: DegreeCert; admin: boolean; print: (list: DegreeCert[], duplicate?: number) => Promise<void> }) {
  const [reason, setReason] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const duplicate = async () => {
    setBusy(true); setError(null);
    const r = await duplicateDegree(cert.id, reason).catch(() => ({ ok: false as const, error: "That did not go through. Try again." }));
    if (r.ok) { setReason(""); await print([cert], r.copy); } else setError(r.error);
    setBusy(false);
  };
  return (
    <section className="flex flex-col gap-5">
      <FactsTable facts={[["Certificate", cert.number], ["Issued on", day(cert.issued_on)], ["Duplicates", cert.copies || null]]} />
      <Btn className="self-start" icon="printer" disabled={busy} onClick={() => print([cert])}>Print certificate</Btn>
      {admin && <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void duplicate(); }}>
        <Fld label="Reason for a duplicate" htmlFor="dc-why"><Input id="dc-why" required minLength={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></Fld>
        {error && <Note ok={false}>{error}</Note>}
        <Btn type="submit" className="self-start" disabled={busy || reason.trim().length < 3}>{busy ? "Making" : "Issue a duplicate"}</Btn>
      </form>}
    </section>
  );
}

function AddStudents({ conv, batches, pending, act, note }: { conv: Convocation; batches: Batch[] } & Form) {
  const [batch, setBatch] = useState(batches[0]?.id ?? 0);
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); act(() => buildRoll(conv.id, batch)); }}>
      <Fld label="Batch" htmlFor="rb-b"><Select id="rb-b" value={batch} onChange={(e) => setBatch(Number(e.target.value))}>{!batches.length && <option value={0}>No batches yet</option>}{batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Fld>
      <Btn type="submit" kind="primary" className="self-start" disabled={pending || !batch}>{pending ? "Adding…" : "Add eligible students"}</Btn>
      {note}
      <p>Only students who are eligible and cleared by every department are added. Doing it again adds new ones and drops anyone no longer eligible.</p>
    </form>
  );
}

function Settings({ conv, pending, act, note }: { conv: Convocation } & Form) {
  const [v, setV] = useState({ medals: String(conv.medals), dist: String(conv.distinction_cgpa), first: String(conv.first_cgpa), second: String(conv.second_cgpa), until: conv.choice_until ?? "" });
  const [once, setOnce] = useState(conv.medal_first_attempt);
  const box = (k: "dist" | "first" | "second", label: string) => <Fld label={label} htmlFor={`cs-${k}`}><Input id={`cs-${k}`} required inputMode="decimal" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></Fld>;
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); act(() => updateConvocation(conv.id, { medals: Number(v.medals), medal_first_attempt: once, distinction_cgpa: Number(v.dist), first_cgpa: Number(v.first), second_cgpa: Number(v.second), choice_until: v.until || null })); }}>
      <fieldset><legend className="ct-label mb-3">CGPA from which each class starts</legend><div className="grid grid-cols-3 gap-3">{box("dist", "Distinction")}{box("first", "First")}{box("second", "Second")}</div></fieldset>
      <Fld label="Medals in each programme" htmlFor="cs-m" hint="Given by CGPA, highest first"><Input id="cs-m" required inputMode="numeric" className="w-28!" value={v.medals} onChange={(e) => setV({ ...v, medals: e.target.value })} /></Fld>
      <Checkbox label="Only for students who passed every course at the first attempt" checked={once} onChange={(e) => setOnce(e.target.checked)} />
      <Fld label="Students choose until" htmlFor="cs-u"><Input id="cs-u" type="date" value={v.until} onChange={(e) => setV({ ...v, until: e.target.value })} /></Fld>
      <SaveBtn pending={pending}>Save</SaveBtn>
      {note}
    </form>
  );
}

function NewConvocation({ pending, act, note, onDone }: { onDone: () => void } & Form) {
  const [f, setF] = useState({ title: "", heldOn: "", venue: "", choiceUntil: "" });
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); act(() => createConvocation(f), onDone); }}>
      <Fld label="Title" htmlFor="nc-t"><Input id="nc-t" required placeholder="12th Convocation" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Fld>
      <Fld label="Date" htmlFor="nc-d"><Input id="nc-d" required type="date" value={f.heldOn} onChange={(e) => setF({ ...f, heldOn: e.target.value })} /></Fld>
      <Fld label="Venue" htmlFor="nc-v"><Input id="nc-v" value={f.venue} onChange={(e) => setF({ ...f, venue: e.target.value })} /></Fld>
      <Fld label="Students choose until" htmlFor="nc-u"><Input id="nc-u" type="date" value={f.choiceUntil} onChange={(e) => setF({ ...f, choiceUntil: e.target.value })} /></Fld>
      <Btn type="submit" kind="primary" className="self-start" disabled={pending}>{pending ? "Adding…" : "Add convocation"}</Btn>
      {note}
    </form>
  );
}
