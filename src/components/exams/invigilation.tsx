"use client";
// An invigilator's duty: today's room is open already, everyone stands as present, and one Save keeps attendance, booklets, extra
// sheets and late arrivals. A row opens at the side to report malpractice; on a phone the booklet is typed there too.
import { StudentName } from "@/ui/student-name";
import { useEffect, useState, useTransition } from "react";
import { roomRoster, markExamAttendance, reportIncident, saveBooklets, type RosterRow } from "@/app/dashboard/exam-cell/actions";
import { UnsavedGuard } from "@/components/marks/unsaved-guard";
import { MarkSeg } from "@/components/teacher/mark-seg";
import tb from "@/components/teacher/teacher.module.css";
import { Btn, Empty, Filter, FilterBar, Fld, Input, Note, Textarea } from "@/ui/parts";
import { Checkbox, Choices, ConfirmDialog, FactsRow, FactsTable, Icon, MarkCell, OpenButton, SidePanel, StateButton } from "@/ui/kit";
import { day, hm, num, shortDay } from "./fmt";

export type Duty = { session_id: number; exam_date: string; starts_at: string; room_id: number; room: { name: string } | null; session: { name: string } | null };
type Book = { b: string; e: string; late: boolean };
const keyOf = (d: Duty) => `${d.session_id}|${d.exam_date}|${d.starts_at}|${d.room_id}`;
const bookOf = (x: RosterRow): Book => ({ b: x.booklet_no ?? "", e: x.extra_sheets == null ? "" : String(x.extra_sheets), late: x.late });

export function InvigilationDesk({ duties, today }: { duties: Duty[]; today: string }) {
  const first = duties.find((d) => d.exam_date === today) ?? duties.find((d) => d.exam_date > today) ?? duties.at(-1);
  const [key, setKey] = useState(first ? keyOf(first) : "");
  const [loaded, setLoaded] = useState<string | null>(null);
  const [seats, setSeats] = useState<RosterRow[]>([]);
  const [absent, setAbsent] = useState<Set<number>>(new Set());
  const [book, setBook] = useState<Record<number, Book>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [pending, start] = useTransition();
  const duty = duties.find((d) => keyOf(d) === key);

  const load = async (d: Duty) => {
    const r = await roomRoster(d.session_id, d.exam_date, d.starts_at, d.room_id);
    setSeats(r); setBook(Object.fromEntries(r.map((x) => [x.seat_id, bookOf(x)]))); setAbsent(new Set(r.filter((x) => x.present === false).map((x) => x.seat_id))); setLoaded(keyOf(d));
  };
  useEffect(() => { if (first) start(() => load(first)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!duty) return <Empty art="no-exams" icon="exams" title="No exam duties coming up" />;

  const booked = (x: RosterRow) => { const v = book[x.seat_id], o = bookOf(x); return !!v && (v.b !== o.b || v.e !== o.e || v.late !== o.late); };
  const moved = (x: RosterRow) => (x.present === false) !== absent.has(x.seat_id);
  const dirty = seats.some((x) => moved(x) || booked(x)), unmarked = seats.some((x) => x.present === null);
  const go = (k: string) => { const d = duties.find((x) => keyOf(x) === k); if (!d) return; setAsking(null); setMsg(null); setOpenId(null); setLoaded(null); setSeats([]); setKey(k); start(() => load(d)); };
  const choose = (k: string) => { if (k === key) return; if (dirty) setAsking(k); else go(k); };
  const setAtt = (id: number, off: boolean) => { setMsg(null); setAbsent((s) => { const n = new Set(s); if (off) n.add(id); else n.delete(id); return n; }); };
  const setB = (x: RosterRow, v: Partial<Book>) => { setMsg(null); setBook((s) => ({ ...s, [x.seat_id]: { ...(s[x.seat_id] ?? bookOf(x)), ...v } })); };
  const save = () => start(async () => {
    const marks = seats.filter((x) => x.present === null || moved(x)), sheets = seats.some(booked);
    let now = seats;
    if (marks.length) {
      const r = await markExamAttendance(marks.map((x) => x.seat_id), marks.map((x) => !absent.has(x.seat_id)));
      if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
      now = seats.map((x) => ({ ...x, present: !absent.has(x.seat_id) })); setSeats(now);
    }
    if (sheets) {
      const r = await saveBooklets(now.map((x) => { const v = book[x.seat_id] ?? bookOf(x); return { seat: x.seat_id, booklet: v.b, extra: v.e ? Number(v.e) : null, late: v.late }; }));
      if (!r.ok) { setMsg({ ok: false, text: `${marks.length ? "Attendance is saved. " : ""}${r.error}` }); return; }
      setSeats(now.map((x) => { const v = book[x.seat_id] ?? bookOf(x); return { ...x, booklet_no: v.b || null, extra_sheets: v.e ? Number(v.e) : null, late: v.late }; }));
    }
    setMsg({ ok: true, text: "Saved" });
  });
  const down = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const all = [...document.querySelectorAll<HTMLInputElement>("input[data-booklet]")]; all[all.indexOf(e.currentTarget) + 1]?.focus();
  };
  const options = duties.map((d) => ({ value: keyOf(d), label: `${d.exam_date === today ? "Today" : shortDay(d.exam_date)} ${hm(d.starts_at)}, ${d.room?.name ?? "Room"}` }));
  const cur = seats.find((x) => x.seat_id === openId);
  const ready = loaded === key;
  return (
    <>
      <UnsavedGuard dirty={dirty && !pending} what="changes to this room" />
      {duties.length > 1 && (duties.length <= 5
        ? <div className="mb-5"><Choices label="Duty" value={key} onChange={([v]) => choose(v)} options={options} /></div>
        : <FilterBar><Filter label="Duty" value={key} onChange={choose} options={options} /></FilterBar>)}
      <FactsRow facts={[["Room", duty.room?.name], ["Date", day(duty.exam_date)], ["Time", hm(duty.starts_at)], ["Exam", duty.session?.name], ["Students", ready ? num(seats.length) : null], ["Absent", ready ? num(absent.size) : null]]} />
      {!ready ? <p role="status">Loading the room</p> : !seats.length ? <Empty art="no-students" icon="exams" title="No students seated here" /> : <>
        <table className={`kc-stick w-full text-left ${tb.table}`}>
          <thead><tr><th className="w-px whitespace-nowrap">Seat</th><th>Student</th><th className="lg:w-[210px]">Attendance</th><th className="text-center max-lg:hidden lg:w-[150px]">Booklet number</th><th className="text-center max-lg:hidden lg:w-[110px]">Extra sheets</th><th className="text-center max-lg:hidden lg:w-[80px]">Late</th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
          <tbody>{seats.map((x) => { const v = book[x.seat_id] ?? bookOf(x); return (
            <tr key={x.seat_id}>
              <td className="whitespace-nowrap tabular-nums">{x.seat_label || x.seat_no}</td>
              <th scope="row"><StudentName id={x.student_id} name={x.student_name}>{x.student_name}{x.needs && <span className="block text-[12px] font-normal">{x.needs}</span>}</StudentName></th>
              <td className="whitespace-nowrap"><MarkSeg name={x.student_name} absent={absent.has(x.seat_id)} onSet={(off) => setAtt(x.seat_id, off)} /></td>
              <td className="kc-mkc max-lg:hidden"><MarkCell label={`${x.student_name}: booklet number`} inputMode="text" maxLength={30} data-booklet changed={v.b !== bookOf(x).b} value={v.b} onChange={(e) => setB(x, { b: e.target.value })} onKeyDown={down} /></td>
              <td className="kc-mkc max-lg:hidden"><MarkCell label={`${x.student_name}: extra sheets`} inputMode="numeric" changed={v.e !== bookOf(x).e} value={v.e} onChange={(e) => setB(x, { e: e.target.value })} /></td>
              <td className="text-center max-lg:hidden"><input type="checkbox" aria-label={`${x.student_name}: late`} checked={v.late} onChange={(e) => setB(x, { late: e.target.checked })} /></td>
              <td className="kc-go"><OpenButton label={`Report or details, ${x.student_name}`} open={openId === x.seat_id} onClick={() => setOpenId(x.seat_id)} /></td>
            </tr>); })}</tbody>
        </table>
        <div className={`kc-save ${tb.save}`} role="region" aria-label="Save the room">
          <p aria-live="polite" className={msg && !msg.ok ? "kc-warn" : undefined}>{msg && !msg.ok ? <><Icon name="warning-circle" size={18} />{msg.text}</> : <><b className="font-semibold">{seats.length - absent.size}</b> present, <b className="font-semibold">{absent.size}</b> absent</>}</p>
          <StateButton state={pending ? "working" : msg?.ok ? "done" : "ready"} ready="Save" working="Saving" done="Saved" disabled={!dirty && !unmarked} onClick={save} />
        </div>
      </>}
      <ConfirmDialog open={asking !== null} onClose={() => setAsking(null)} onConfirm={() => asking && go(asking)} title="Leave without saving?" confirm="Leave" keep="Stay">Changes to {duty.room?.name ?? "this room"} are not saved.</ConfirmDialog>
      <SidePanel open={!!cur} onClose={() => setOpenId(null)} title={cur?.student_name ?? "Student"}>
        {cur && <Student key={cur.seat_id} x={cur} v={book[cur.seat_id] ?? bookOf(cur)} set={(v) => setB(cur, v)} />}
      </SidePanel>
    </>
  );
}

function Student({ x, v, set }: { x: RosterRow; v: Book; set: (v: Partial<Book>) => void }) {
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col gap-7">
      <FactsTable facts={[["Seat", x.seat_label || x.seat_no], ["Admission no", x.admission_no], ["Needs", x.needs]]} />
      <div className="flex flex-col gap-4 lg:hidden">
        <Fld label="Booklet number" htmlFor="iv-b"><Input id="iv-b" maxLength={30} value={v.b} onChange={(e) => set({ b: e.target.value })} /></Fld>
        <Fld label="Extra sheets" htmlFor="iv-e"><Input id="iv-e" inputMode="numeric" value={v.e} onChange={(e) => set({ e: e.target.value })} /></Fld>
        <Checkbox label="Came late" checked={v.late} onChange={(e) => set({ late: e.target.checked })} />
        <p className="text-[12px]">Close and press Save to keep these.</p>
      </div>
      <section className="flex flex-col gap-4">
        <h3 className="text-[15.5px] font-semibold">Report malpractice</h3>
        <Fld label="What happened" htmlFor="iv-r"><Textarea id="iv-r" required rows={4} value={text} onChange={(e) => setText(e.target.value)} /></Fld>
        {msg && <Note ok={msg.ok}>{msg.text}</Note>}
        <Btn kind="primary" className="self-start" disabled={pending || text.trim().length < 3} onClick={() => start(async () => { const r = await reportIncident(x.seat_id, text); setMsg(r.ok ? { ok: true, text: r.message ?? "Reported" } : { ok: false, text: r.error }); if (r.ok) setText(""); })}>{pending ? "Sending…" : "Report to the exam cell"}</Btn>
      </section>
    </div>
  );
}
