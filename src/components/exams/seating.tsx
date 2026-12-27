"use client";
// Seating and invigilation of one exam. Four blocks say where it stands and hold its steps: rooms, seats, duties, scribes and extra
// time. Under them the duties, today's or the next exam day's first; a row opens at the side to change who is on duty.
// Printed papers (room charts, duty statement) are as before.
import { useState } from "react";
import { downloadPdf, downloadPdfBook } from "@/lib/pdf";
import { addRoom, setRoomActive, generateSeating, assignDuties, seatingChart, swapDuty, saveAccommodation, removeAccommodation, setDutyRole, dutySummary, sendDutiesToHr } from "@/app/dashboard/exam-cell/actions";
import { onControl } from "@/components/teacher/go-row";
import tb from "@/components/teacher/teacher.module.css";
import { Face, Btn, Chip, Empty, Filter, FilterBar, Fld, IconBtn, Input, Note, PageHead, Select } from "@/ui/parts";
import { Checkbox, Choices, ConfirmDialog, FactsTable, Insight, InsightRow, OpenButton, SidePanel, Switch } from "@/ui/kit";
import { ExamFilter, useAct, type Answer } from "./desk-parts";
import { count, day, hm, num, shortDay } from "./fmt";
import { StaffFace, StaffName } from "@/ui/student-name";

type DutyCounts = { invigilation: number; chief: number; squad: number; relieving: number; scripts: number; papers_set: number; papers_moderated: number };
export type RoomRow = { id: number; name: string; capacity: number; active: boolean; special?: boolean };
export type Duty = { id: number; exam_date: string; starts_at: string; role?: string; room: { name: string } | null; staff: { id: number; full_name: string } | null };
// 0934: what HR has done with the duties this exam cell sent (counts only; pay is in Eternity HR)
export type HrDutyStatus = { link_on: boolean; campus_linked: boolean; can_send: boolean; sends: number; last_sent_at: string | null; last_sent_email: string | null;
  hr: { received_at: string; people: number; waiting: number; approved: number; paid: number } | null } | null;
export type Accommodation = { id: number; session_id: number | null; scribe: boolean; scribe_name: string | null; extra_minutes: number; note: string | null; student: { full_name: string; admission_no: string; photo_path?: string | null; gender?: string | null } | null };
type Person = { id: number; name: string };
const ROLE: Record<string, string> = { invigilator: "Invigilator", chief: "Chief superintendent", squad: "Squad", relieving: "Relieving" };
type Panel = "rooms" | "assign" | "needs" | "statement" | number | null;

export function SeatingDesk({ rooms, sessions, sessionId, sessionName, seated, duties, school, teachers, accommodations, hrStatus, onLeave, today }: {
  rooms: RoomRow[]; sessions: { id: number; name: string }[]; sessionId: number; sessionName: string; seated: number; school: string; duties: Duty[]; teachers: Person[];
  accommodations: Accommodation[]; hrStatus: HrDutyStatus; onLeave: { duty_id: number; staff_name: string; exam_date: string }[]; today: string;
}) {
  const [panel, setPanel] = useState<Panel>(null);
  const [replan, setReplan] = useState(false);
  const { msg, setMsg, pending, run, note } = useAct();
  const [working, setWorking] = useState(false);
  const away = new Set(onLeave.map((x) => x.duty_id));
  const days = [...new Set(duties.map((d) => d.exam_date))].sort();
  const near = days.find((d) => d >= today) ?? "";
  const [date, setDate] = useState<string | null>(null);
  const [room, setRoom] = useState("");
  const [who, setWho] = useState("");
  const on = date ?? near;
  const list = duties.filter((d) => (who === "leave" ? away.has(d.id) : !on || d.exam_date === on) && (!room || d.room?.name === room));
  const inUse = rooms.filter((r) => r.active), seats = inUse.reduce((a, r) => a + r.capacity, 0);
  const cur = typeof panel === "number" ? duties.find((d) => d.id === panel) : undefined;
  const next = !sessionId ? null : !inUse.length ? "rooms" : !seated ? "plan" : !duties.length ? "assign" : null;
  const show = (p: Panel) => { setMsg(null); setPanel(p); };
  const plan = () => run(() => generateSeating(sessionId), () => setReplan(false));

  const charts = async () => {
    setMsg(null); setWorking(true);
    try {
      const rows = await seatingChart(sessionId);
      if (!rows.length) { setMsg({ ok: false, text: "Plan the seating first." }); return; }
      const keys = [...new Set(rows.map((r) => `${r.exam_date}|${r.starts_at}|${r.room}`))];
      await downloadPdfBook(keys.map((k) => { const [d, s, room] = k.split("|"); const list = rows.filter((r) => `${r.exam_date}|${r.starts_at}|${r.room}` === k);
        return { filename: `Seating ${room} ${d} ${hm(s)}`, title: `Seating: ${room}`, meta: [sessionName, `${d} ${hm(s)}`], school,
          blocks: [{ kind: "facts" as const, items: [["Room", room], ["Invigilators", list[0]?.invigilators ?? "-"], ["Candidates", String(list.length)]] as [string, string][] },
            { kind: "table" as const, headers: ["Seat", "Student", "Admission no.", "Needs", "Booklet no.", "Signature"], rows: list.map((r) => [r.seat_label || String(r.seat_no), r.student_name, r.admission_no, r.needs ?? "", "", ""]) }] }; }), `Seating ${sessionName}`);
      setMsg({ ok: true, text: `${keys.length} room charts downloaded.` });
    } catch { setMsg({ ok: false, text: "The charts could not be made. Try again." }); }
    finally { setWorking(false); }
  };

  return (
    <div>
      <PageHead title="Seating and invigilation">
        {!!sessionId && <Btn onClick={() => show("statement")}>Duty statement</Btn>}
        {!!sessionId && <Btn kind={seated && duties.length ? "primary" : "secondary"} icon="download" disabled={working || !seated} onClick={() => void charts()}>{working ? "Preparing…" : "Room charts"}</Btn>}
      </PageHead>
      <InsightRow className="[&>section]:min-h-0!">
        <Insight title="Rooms in use" figure={num(inUse.length)} word={count(seats, "seat")}><Btn size={28} kind={next === "rooms" ? "primary" : "secondary"} onClick={() => show("rooms")}>Rooms</Btn></Insight>
        {!!sessionId && <Insight title="Seats planned" figure={num(seated)}><Btn size={28} kind={next === "plan" ? "primary" : "secondary"} disabled={pending} onClick={() => (seated ? setReplan(true) : plan())}>{pending && next === "plan" ? "Planning…" : seated ? "Plan again" : "Plan seating"}</Btn></Insight>}
        {!!sessionId && <Insight title="Invigilation duties" figure={num(duties.length)}><Btn size={28} kind={next === "assign" ? "primary" : "secondary"} disabled={!seated} onClick={() => show("assign")}>{duties.length ? "Assign again" : "Assign duties"}</Btn></Insight>}
        <Insight title="Scribes and extra time" figure={num(accommodations.length)} word={accommodations.length === 1 ? "student" : "students"}><Btn size={28} onClick={() => show("needs")}>{accommodations.length ? "Open" : "Add a student"}</Btn></Insight>
      </InsightRow>
      {msg && panel === null && <div className="mb-4">{note}</div>}
      {onLeave.length > 0 && who !== "leave" && (
        <div className="mb-4 flex flex-wrap items-center gap-3"><Note ok={false}>{count(onLeave.length, "invigilator")} on duty while on leave</Note><Btn size={28} onClick={() => setWho("leave")}>Show</Btn></div>
      )}

      <FilterBar clear={(date !== null && date !== near) || room || who ? () => { setDate(null); setRoom(""); setWho(""); } : undefined}>
        <ExamFilter sessions={sessions} sessionId={sessionId} />
        {days.length > 0 && who !== "leave" && <Filter label="Date" value={on} changed={on !== near} onChange={setDate} options={[...days.map((d) => ({ value: d, label: d === today ? `Today, ${shortDay(d)}` : shortDay(d) })), { value: "", label: "All" }]} />}
        {duties.length > 0 && <Filter label="Room" value={room} changed={!!room} onChange={setRoom} options={[{ value: "", label: "All" }, ...[...new Set(duties.map((d) => d.room?.name ?? ""))].sort().map((r) => ({ value: r, label: r }))]} />}
        {onLeave.length > 0 && <Filter label="Invigilators" value={who} changed={!!who} onChange={setWho} options={[{ value: "", label: "All" }, { value: "leave", label: "On leave" }]} />}
      </FilterBar>

      {!sessionId ? <Empty art="no-exams" icon="exams" title="No exams this year yet" action={<Btn href="/dashboard/exam-timetable">Exam timetable</Btn>} />
        : !duties.length ? <Empty art="no-exams" icon="exams" title={seated ? "No duties yet" : "Seating not planned"} />
        : !list.length ? <Empty art="no-results" icon="exams" title="No duties match" /> : (
        <table className={`kc-stick w-full text-left ${tb.table}`}>
          <thead><tr>{(!on || who === "leave") && <th>Date</th>}<th>Time</th><th>Room</th><th>Invigilator</th><th className="max-lg:hidden">Duty</th><th className="max-lg:hidden">Leave</th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
          <tbody>{list.map((d) => (
            <tr key={d.id} data-row="" onClick={(e) => { if (!onControl(e) && !window.getSelection()?.toString()) show(d.id); }}>
              {(!on || who === "leave") && <th scope="row" className="whitespace-nowrap">{shortDay(d.exam_date)}</th>}
              <td className="whitespace-nowrap tabular-nums">{hm(d.starts_at)}</td><td>{d.room?.name}</td>
              <td className="font-semibold">{d.staff && <StaffName id={d.staff.id} name={d.staff.full_name} />}{away.has(d.id) && <span className="block lg:hidden"><Chip tone="bad">On leave</Chip></span>}</td>
              <td className="max-lg:hidden">{ROLE[d.role ?? "invigilator"] ?? d.role}</td><td className="max-lg:hidden">{away.has(d.id) && <Chip tone="bad">On leave</Chip>}</td>
              <td className="kc-go"><OpenButton label={`${d.room?.name}, ${d.staff?.full_name}`} open={panel === d.id} onClick={() => show(d.id)} /></td>
            </tr>))}
          </tbody>
        </table>
      )}

      <ConfirmDialog open={replan} onClose={() => setReplan(false)} onConfirm={plan} busy={pending} error={replan && msg && !msg.ok ? msg.text : null} title="Plan the seating again?" confirm="Plan again" keep="Keep this plan">
        New seats are given to everyone, and invigilation duties must be assigned again.
      </ConfirmDialog>
      <SidePanel open={panel !== null && (typeof panel === "string" || !!cur)} onClose={() => { setPanel(null); setMsg(null); }}
        title={panel === "rooms" ? "Exam rooms" : panel === "assign" ? "Assign duties" : panel === "needs" ? "Scribes and extra time" : panel === "statement" ? "Duty statement" : cur?.room?.name ?? "Duty"}>
        {panel === "rooms" && <Rooms rooms={rooms} />}
        {panel === "assign" && <Assign sessionId={sessionId} has={duties.length} />}
        {panel === "needs" && <Needs rows={accommodations} sessionId={sessionId} />}
        {panel === "statement" && <Statement sessionId={sessionId} sessionName={sessionName} school={school} hr={hrStatus} />}
        {cur && <DutyForm key={cur.id} d={cur} teachers={teachers} away={away.has(cur.id)} />}
      </SidePanel>
    </div>
  );
}

function DutyForm({ d, teachers, away }: { d: Duty; teachers: Person[]; away: boolean }) {
  const [staff, setStaff] = useState(String(d.staff?.id ?? ""));
  const [role, setRole] = useState(d.role ?? "invigilator");
  const { pending, run, note } = useAct();
  const newStaff = staff !== String(d.staff?.id ?? ""), newRole = role !== (d.role ?? "invigilator");
  const save = async (): Promise<Answer> => {
    if (newStaff) { const r = await swapDuty(d.id, Number(staff)); if (!r.ok || !newRole) return r; }
    return setDutyRole(d.id, role);
  };
  const people = [...(d.staff ? [{ id: d.staff.id, name: d.staff.full_name }] : []), ...teachers.filter((t) => t.id !== d.staff?.id)];
  return (
    <div className="flex flex-col gap-5">
      <FactsTable facts={[["Date", day(d.exam_date)], ["Time", hm(d.starts_at)], ["Room", d.room?.name], ["On leave", away ? <Chip key="l" tone="bad">{d.staff?.full_name}</Chip> : null]]} />
      {d.staff && <p className="flex items-center gap-3 font-semibold"><StaffFace id={d.staff.id} name={d.staff.full_name} size={40} />{d.staff.full_name}</p>}
      <Fld label="Invigilator" htmlFor="du-who">{teachers.length ? <Select id="du-who" value={staff} onChange={(e) => setStaff(e.target.value)}>{people.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select> : <Input id="du-who" readOnly value={d.staff?.full_name ?? ""} />}</Fld>
      <Fld label="Duty"><Choices label="Duty" value={role} onChange={([v]) => setRole(v)} options={Object.entries(ROLE).map(([value, label]) => ({ value, label }))} /></Fld>
      {note}
      <Btn kind="primary" className="self-start" disabled={pending || (!newStaff && !newRole)} onClick={() => run(save)}>{pending ? "Saving…" : "Save"}</Btn>
    </div>
  );
}

function Rooms({ rooms }: { rooms: RoomRow[] }) {
  const [name, setName] = useState("");
  const [by, setBy] = useState("seats");
  const [cap, setCap] = useState("40");
  const [rowsN, setRowsN] = useState(""); const [benches, setBenches] = useState(""); const [perBench, setPerBench] = useState("2");
  const [special, setSpecial] = useState(false);
  const act = useAct();
  const flip = async (id: number, active: boolean) => { const r = await setRoomActive(id, active); if (r.ok) act.run(async () => r); return r; };
  const ready = !!name.trim() && (by === "seats" ? !!cap.trim() : !!rowsN.trim() && !!benches.trim());
  return (
    <div className="flex flex-col gap-8">
      {rooms.length > 0 && (
        <table className="w-full text-left">
          <thead><tr><th>Room</th><th className="text-center">Seats</th><th>In use</th></tr></thead>
          <tbody>{rooms.map((r) => <tr key={r.id}><th scope="row">{r.name}{r.special && <span className="block text-[12px] font-normal">Scribes and extra time</span>}</th><td className="text-center tabular-nums">{r.capacity}</td><td><Switch checked={r.active} label={`${r.name} in use`} onChange={(v) => flip(r.id, v)} /></td></tr>)}</tbody>
        </table>
      )}
      <section className="flex flex-col gap-4" aria-label="Add a room">
        <h3 className="text-[15.5px] font-semibold">Add a room</h3>
        <Fld label="Name" htmlFor="rm-name"><Input id="rm-name" required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></Fld>
        <Fld label="Seats"><Choices label="Seats" value={by} onChange={([v]) => setBy(v)} options={[{ value: "seats", label: "Total" }, { value: "layout", label: "Rows and benches" }]} /></Fld>
        {by === "seats" ? <Fld label="Number of seats" htmlFor="rm-cap"><Input id="rm-cap" required inputMode="numeric" className="w-28!" value={cap} onChange={(e) => setCap(e.target.value)} /></Fld> : (
          <div className="grid grid-cols-3 gap-3">
            <Fld label="Rows" htmlFor="rm-rows"><Input id="rm-rows" required inputMode="numeric" value={rowsN} onChange={(e) => setRowsN(e.target.value)} /></Fld>
            <Fld label="Benches a row" htmlFor="rm-ben"><Input id="rm-ben" required inputMode="numeric" value={benches} onChange={(e) => setBenches(e.target.value)} /></Fld>
            <Fld label="On a bench" htmlFor="rm-per"><Select id="rm-per" value={perBench} onChange={(e) => setPerBench(e.target.value)}><option value="1">1</option><option value="2">2</option><option value="3">3</option></Select></Fld>
          </div>
        )}
        <Checkbox checked={special} onChange={(e) => setSpecial(e.target.checked)} label="For scribes and extra time" />
        {act.note}
        <Btn kind="primary" className="self-start" disabled={act.pending || !ready}
          onClick={() => act.run(() => addRoom(name, cap, { rows: by === "layout" ? rowsN : "", benches: by === "layout" ? benches : "", perBench }, special), () => { setName(""); setSpecial(false); })}>Add room</Btn>
      </section>
    </div>
  );
}

function Assign({ sessionId, has }: { sessionId: number; has: number }) {
  const [per, setPer] = useState("1");
  const { pending, run, note } = useAct();
  return (
    <div className="flex flex-col gap-5">
      <Fld label="Invigilators in each room" htmlFor="as-per"><Input id="as-per" inputMode="numeric" className="w-28!" value={per} onChange={(e) => setPer(e.target.value)} /></Fld>
      {has > 0 && <p>Duties from today on are given out again. Changes made by hand are lost.</p>}
      {note}
      <Btn kind="primary" className="self-start" disabled={pending} onClick={() => run(() => assignDuties(sessionId, Number(per) || 1))}>{pending ? "Assigning…" : has ? "Assign again" : "Assign duties"}</Btn>
    </div>
  );
}

function Needs({ rows, sessionId }: { rows: Accommodation[]; sessionId: number }) {
  const [adm, setAdm] = useState(""); const [scribe, setScribe] = useState(false); const [scribeName, setScribeName] = useState("");
  const [extra, setExtra] = useState("0"); const [text, setText] = useState(""); const [all, setAll] = useState(true);
  const [gone, setGone] = useState<Accommodation | null>(null);
  const { pending, run, note } = useAct();
  return (
    <div className="flex flex-col gap-8">
      {rows.length > 0 && (
        <table className="w-full text-left">
          <thead><tr><th>Student</th><th>Needs</th><th><span className="sr-only">Remove</span></th></tr></thead>
          <tbody>{rows.map((a) => (
            <tr key={a.id}>
              <th scope="row"><span className="flex items-center gap-3"><Face name={a.student?.full_name ?? ""} photo={a.student?.photo_path} gender={a.student?.gender} size={28} /><span>{a.student?.full_name}<span className="block text-[12px] font-normal">{a.student?.admission_no}</span></span></span></th>
              <td className="py-2!">{a.scribe && <span className="block">Scribe{a.scribe_name ? `: ${a.scribe_name}` : ""}</span>}{a.extra_minutes > 0 && <span className="block">{a.extra_minutes} minutes extra</span>}{a.note && <span className="block">{a.note}</span>}<span className="block text-[12px]">{a.session_id ? "This exam" : "Every exam"}</span></td>
              <td className="w-px"><IconBtn icon="trash" label={`Remove ${a.student?.full_name}`} disabled={pending} onClick={() => setGone(a)} /></td>
            </tr>))}
          </tbody>
        </table>
      )}
      <section className="flex flex-col gap-4" aria-label="Add a student">
        <h3 className="text-[15.5px] font-semibold">Add a student</h3>
        <Fld label="Admission number" htmlFor="ac-adm"><Input id="ac-adm" required value={adm} onChange={(e) => setAdm(e.target.value)} /></Fld>
        <Checkbox checked={scribe} onChange={(e) => setScribe(e.target.checked)} label="Scribe" />
        {scribe && <Fld label="Scribe's name" htmlFor="ac-scr"><Input id="ac-scr" value={scribeName} onChange={(e) => setScribeName(e.target.value)} /></Fld>}
        <Fld label="Extra minutes" htmlFor="ac-ext"><Input id="ac-ext" inputMode="numeric" className="w-28!" value={extra} onChange={(e) => setExtra(e.target.value)} /></Fld>
        <Fld label="Note" htmlFor="ac-note"><Input id="ac-note" placeholder="Ground-floor room" value={text} onChange={(e) => setText(e.target.value)} /></Fld>
        <Checkbox checked={all} onChange={(e) => setAll(e.target.checked)} label="Every exam" />
        {note}
        <Btn kind="primary" className="self-start" disabled={pending || !adm.trim()}
          onClick={() => run(() => saveAccommodation({ admissionNo: adm, sessionId: all ? null : sessionId || null, scribe, scribeName: scribe ? scribeName : "", extra: Number(extra) || 0, note: text }), () => { setAdm(""); setScribe(false); setScribeName(""); setExtra("0"); setText(""); })}>Save</Btn>
      </section>
      <ConfirmDialog open={!!gone} onClose={() => setGone(null)} title={`Remove ${gone?.student?.full_name ?? "student"}?`} confirm="Remove" busy={pending} onConfirm={() => { const id = gone!.id; run(() => removeAccommodation(id)); setGone(null); }} />
    </div>
  );
}

function Statement({ sessionId, sessionName, school, hr }: { sessionId: number; sessionName: string; school: string; hr: HrDutyStatus }) {
  const [busy, setBusy] = useState(false);
  const { pending, run, note, setMsg } = useAct();
  const download = async () => {
    setMsg(null); setBusy(true);
    try {
      const rows = await dutySummary(sessionId);
      if (!rows.length) { setMsg({ ok: false, text: "No duties, papers set or scripts evaluated yet." }); return; }
      const sum = (k: keyof DutyCounts) => String(rows.reduce((a, r) => a + Number(r[k]), 0));
      await downloadPdf({ filename: `Duties ${sessionName}`, title: "Duty statement", meta: [sessionName], school,
        blocks: [{ kind: "table", headers: ["Staff", "Code", "Invigilation", "Chief supdt.", "Squad", "Relieving", "Scripts", "Papers set", "Moderated"], right: [2, 3, 4, 5, 6, 7, 8],
          rows: [...rows.map((r) => [r.staff_name, r.employee_code ?? "", String(r.invigilation), String(r.chief), String(r.squad), String(r.relieving), String(r.scripts), String(r.papers_set), String(r.papers_moderated)]),
            ["Total", "", sum("invigilation"), sum("chief"), sum("squad"), sum("relieving"), sum("scripts"), sum("papers_set"), sum("papers_moderated")]] },
          { kind: "signatures", labels: ["Prepared by", "Controller of Examinations"] }] });
      setMsg({ ok: true, text: `Duty statement for ${rows.length} staff downloaded.` });
    } catch { setMsg({ ok: false, text: "The statement could not be made. Try again." }); }
    finally { setBusy(false); }
  };
  return (
    <div className="flex flex-col gap-6">
      <FactsTable facts={[["Exam", sessionName], ["Pay", "Eternity HR"],
        ...(hr?.link_on && hr.campus_linked && hr.hr ? [["Staff in HR", num(hr.hr.people)], ["Waiting", num(hr.hr.waiting)], ["Approved", num(hr.hr.approved)], ["Paid", num(hr.hr.paid)]] as [string, string][] : [])]} />
      {hr?.link_on && !hr.campus_linked && <Note ok={false}>Link this campus to its HR organisation in Settings, Campus links</Note>}
      {hr?.link_on && hr.campus_linked && !hr.hr && <p>{hr.sends ? "Sent. HR shows it within a minute." : "Send it to HR once the last paper is over."}</p>}
      {note}
      <div className="flex flex-wrap gap-2">
        <Btn kind="primary" icon="download" disabled={busy || pending} onClick={() => void download()}>{busy ? "Preparing…" : "Download"}</Btn>
        {hr?.link_on && hr.can_send && <Btn disabled={pending || busy || !hr.campus_linked} onClick={() => run(() => sendDutiesToHr(sessionId))}>{hr.sends ? "Send to HR again" : "Send to HR"}</Btn>}
      </div>
    </div>
  );
}
