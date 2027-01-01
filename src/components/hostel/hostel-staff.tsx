"use client";
// The hostel for wardens, student affairs and the head of the institution: passes to decide, who is late, tonight's roll, the rooms
// (read only here) and the wardens. The office gives out rooms and keeps passes.tsx and operations.tsx.
import { StaffName, StudentFace, StudentName } from "@/ui/student-name";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { nowMs } from "@/lib/clock";
import { markRoll, passStep, setWarden } from "@/app/dashboard/hostel/pass-actions";
import type { HostelView } from "@/components/operations/operations";
import type { LateRow, PassRow } from "@/components/hostel/passes";
import { FactBlocks, Facts, None, Records } from "@/components/student/record-list";
import { Face, Btn, Fld, Input, Note, Select } from "@/ui/parts";
import { Icon, Sign, StateButton } from "@/ui/kit";

type Msg = { ok: boolean; text: string } | null;
const Say = ({ m }: { m: Msg }) => (m ? <Note ok={m.ok}>{m.text}</Note> : null);
const when = (s: string) => new Date(s).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const span = (m: number) => (m >= 120 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);
const kindOf = (k: string) => (k === "home" ? "Going home" : "Outing");
const STATUS: Record<string, string> = { pending: "To decide", approved: "Approved", out: "Out now", back: "Back", declined: "Declined", cancelled: "Cancelled" };
const NEXT: Record<string, [string, string]> = { pending: ["approve", "Approve"], approved: ["left", "Left now"], out: ["back", "Back now"] };
const isLate = (p: PassRow) => p.status === "out" && new Date(p.back_by).getTime() < nowMs();
const warn = (t: string) => <span className="kc-word"><Icon name="warning-circle" size={18} />{t}</span>;

export function StaffPasses({ passes, late }: { passes: PassRow[]; late: LateRow[] }) {
  const state = (p: PassRow) => (isLate(p) ? warn("Late") : p.status === "pending" && p.needs_parent && !p.parent_ok_at ? "Waiting for a parent" : STATUS[p.status] ?? p.status);
  const order = ["pending", "out", "approved"];
  const n = (s: string) => passes.filter((p) => p.status === s).length;
  const why = (r: LateRow) => (r.what === "not_back_overnight" ? warn("Not back by the end of the day") : r.what === "not_back" ? warn("Not back yet") : `Back ${when(r.returned_at!)}`);
  return (
    <div>
      <FactBlocks facts={[["To decide", n("pending")], ["Out now", n("out")], ["Late", late.length]]} />
      <div className="space-y-9">
        <Records label="Passes" title="Passes" none="No passes waiting or out."
          columns={[{ label: "Student", width: "18%" }, { label: "Kind", width: "12%" }, { label: "Leaving", width: "14%" }, { label: "Back by", width: "14%" }, { label: "Reason" }, { label: "Status", width: "15%" }, { label: "Next", width: "11%" }]}
          rows={[...passes].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status)).map((p) => ({ id: p.id, name: p.student?.full_name ?? "Pass",
            cells: [<StudentName key="n" id={p.student_id} name={p.student?.full_name ?? ""} />, kindOf(p.kind), when(p.out_at), when(p.back_by), p.reason, <span key="s">{state(p)}</span>, NEXT[p.status] && <Next key="n" p={p} />],
            body: <><Facts facts={[["Status", state(p)], ["Kind", kindOf(p.kind)], ["Leaving", when(p.out_at)], ["Back by", when(p.back_by)], ["Reason", p.reason], ["Parent", p.needs_parent && (p.parent_ok_at ? `Said yes, ${when(p.parent_ok_at)}` : "Not answered yet")], ["Note", p.decision_note]]} />{p.status === "pending" && <Decide p={p} />}</> }))} />
        {late.length > 0 && (
          <Records label="Late" title="Late" size={10} columns={[{ label: "Student", width: "24%" }, { label: "Kind", width: "16%" }, { label: "Due back", width: "18%" }, { label: "Late by", width: "14%", align: "right" }, { label: "Status" }]}
            rows={late.map((r) => ({ id: r.id, name: r.student_name, cells: [<StudentName key="n" id={r.student_id} name={r.student_name} />, kindOf(r.kind), when(r.back_by), span(r.late_minutes), <span key="w">{why(r)}</span>], body: <Facts facts={[["Status", why(r)], ["Kind", kindOf(r.kind)], ["Left", when(r.out_at)], ["Due back", when(r.back_by)], ["Late by", span(r.late_minutes)]]} /> }))} />
        )}
      </div>
    </div>
  );
}
function useStep(id: number) {
  const router = useRouter();
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  return { msg, pending, step: (s: string, note = "") => start(async () => { const r = await passStep(id, s, note); setMsg(r.ok ? { ok: true, text: r.message ?? "Saved" } : { ok: false, text: r.error }); router.refresh(); }) };
}
function Next({ p }: { p: PassRow }) {
  const { msg, pending, step } = useStep(p.id);
  const [to, word] = NEXT[p.status];
  return <span className="relative z-10 flex flex-col items-start gap-1"><Btn size={28} disabled={pending} aria-label={`${word}, ${p.student?.full_name ?? ""}`} onClick={() => step(to)}>{pending ? "Saving" : word}</Btn>{msg && !msg.ok && <Say m={msg} />}</span>;
}
function Decide({ p }: { p: PassRow }) {
  const { msg, pending, step } = useStep(p.id);
  const [note, setNote] = useState("");
  return (
    <div className="flex flex-col gap-4">
      <Fld label="Note to the family" htmlFor="hp-note" hint="Needed to decline"><Input id="hp-note" value={note} onChange={(e) => setNote(e.target.value)} /></Fld>
      <div className="flex gap-2"><Btn kind="primary" disabled={pending} onClick={() => step("approve", note)}>Approve</Btn><Btn disabled={pending || !note.trim()} onClick={() => step("decline", note)}>Decline</Btn></div>
      <Say m={msg} />
    </div>
  );
}

/** Tonight's roll: everyone is here until marked absent; students away on a pass are filled in. */
export function StaffRoll({ hostelId, day, rows }: { hostelId: number; day: string; rows: { student_id: number; student_name: string; room: string; status: string | null; on_pass: boolean }[] }) {
  const router = useRouter();
  const [absent, setAbsent] = useState<Set<number>>(new Set(rows.filter((r) => r.status === "absent").map((r) => r.student_id)));
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  if (!rows.length) return <None art="no-students">No students in this hostel.</None>;
  const flip = (id: number) => setAbsent((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const rooms = new Map<string, typeof rows>();
  for (const r of rows) rooms.set(r.room, [...(rooms.get(r.room) ?? []), r]);
  const away = rows.filter((r) => r.on_pass).length;
  return (
    <div>
      <FactBlocks facts={[["Here", rows.length - away - absent.size], ["Absent", absent.size], ["On a pass", away]]} />
      {rows.some((r) => r.status) && <p className="kc-fine mb-4"><Sign kind="ok" size={18} />Taken. You can correct it.</p>}
      <div className="overflow-x-auto"><table className="w-full" aria-label="Roll call">
        <thead><tr><th scope="col" className="w-[16%] text-left">Room</th><th scope="col" className="text-left">Press a name to mark it absent</th></tr></thead>
        <tbody>{[...rooms].map(([room, list]) => (
          <tr key={room}><th scope="row" className="text-left">{room}</th>
            <td><span className="flex flex-wrap gap-2 py-1">{list.map((r) => { const off = absent.has(r.student_id); return (
              <button key={r.student_id} type="button" disabled={r.on_pass} aria-pressed={off} onClick={() => flip(r.student_id)} className={`inline-flex min-h-10 items-center gap-2 rounded-[8px] px-3 ${r.on_pass ? "" : off ? "bg-[#f7dfe3]" : "bg-panel hover:bg-[#e2e2e2]"}`}>
                <Sign kind={r.on_pass ? "leave" : off ? "no" : "ok"} size={18} /><StudentFace id={r.student_id} name={r.student_name} still />{r.student_name}{r.on_pass ? ", on a pass" : off ? ", absent" : ""}</button>); })}</span></td></tr>))}</tbody>
      </table></div>
      <div className="mt-5 flex flex-wrap items-center gap-4">
        <StateButton type="button" state={pending ? "working" : "ready"} ready={absent.size ? `Save, ${absent.size} absent` : "Save, all here"} working="Saving" done="Saved" onClick={() => start(async () => { const r = await markRoll(hostelId, day, [...absent]); setMsg(r.ok ? { ok: true, text: r.message ?? "Saved" } : { ok: false, text: r.error }); router.refresh(); })} />
        <Say m={msg} />
      </div>
    </div>
  );
}

export function StaffRooms({ hostels }: { hostels: HostelView[] }) {
  const rooms = hostels.flatMap((h) => h.rooms.map((r) => ({ h, r, free: r.beds - r.beds_taken.length })));
  const beds = rooms.reduce((n, x) => n + x.r.beds, 0), free = rooms.reduce((n, x) => n + x.free, 0);
  const KIND: Record<string, string> = { boys: "Boys", girls: "Girls", mixed: "Mixed" };
  return (
    <div>
      <FactBlocks facts={[["Beds taken", `${beds - free}/${beds}`], ["Free beds", free], ["Rooms", rooms.length]]} />
      <Records art="hostel-empty" label="Rooms" none="No rooms yet. Your office will add them." search={rooms.length > 10 ? "Student or room" : undefined}
        filters={rooms.length ? [...(hostels.length > 1 ? [{ key: "hostel", label: "Hostel", options: [{ value: "", label: "All" }, ...hostels.map((h) => ({ value: String(h.id), label: h.name }))] }] : []), { key: "free", label: "Beds", options: [{ value: "", label: "All" }, { value: "free", label: "With a free bed" }] }] : []}
        columns={[{ label: "Room", width: "13%" }, { label: "Hostel", width: "20%" }, { label: "Beds taken", width: "12%", align: "right" }, { label: "Free", width: "9%", align: "right" }, { label: "Students" }]}
        rows={rooms.map(({ h, r, free: f }) => ({ id: r.id, name: `${h.name}, room ${r.name}`, find: r.beds_taken.map((b) => `${b.name} ${b.adm}`).join(" "), tags: { hostel: String(h.id), free: f > 0 ? "free" : "full" },
          cells: [r.name, h.name, `${r.beds_taken.length}/${r.beds}`, f, <span key="n" className="flex flex-wrap items-center gap-x-4 gap-y-1">{r.beds_taken.map((b) => <span key={b.id} className="flex items-center gap-3"><Face name={b.name} photo={b.photo} gender={b.gender} size={28} />{b.name}</span>)}</span>],
          body: <Facts facts={[["Hostel", `${h.name}, ${(KIND[h.kind] ?? h.kind).toLowerCase()}`], ["Warden", h.warden && <StaffName key="w" id={h.wardenId} name={h.warden} />], ...Array.from({ length: r.beds }, (_, i): [string, React.ReactNode] => { const b = r.beds_taken.find((x) => x.bed === i + 1); return [`Bed ${i + 1}`, b ? `${b.name}, ${b.adm}` : "Free"]; })]} /> }))} />
    </div>
  );
}

export function StaffWardens({ hostels, staff }: { hostels: { id: number; name: string; warden_staff_id: number | null }[]; staff: { id: number; name: string }[] }) {
  const name = (id: number | null) => staff.find((s) => s.id === id)?.name ?? "Nobody yet";
  return (
    <Records art="hostel-empty" label="Wardens" none="No hostels yet." columns={[{ label: "Hostel", width: "40%" }, { label: "Warden" }]}
      rows={hostels.map((h) => ({ id: h.id, name: h.name, cells: [h.name, h.warden_staff_id ? <StaffName key="w" id={h.warden_staff_id} name={name(h.warden_staff_id)} /> : name(h.warden_staff_id)], body: <NameWarden h={h} staff={staff} /> }))} />
  );
}
function NameWarden({ h, staff }: { h: { id: number; name: string; warden_staff_id: number | null }; staff: { id: number; name: string }[] }) {
  const router = useRouter();
  const [who, setWho] = useState(String(h.warden_staff_id ?? ""));
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await setWarden(h.id, who ? Number(who) : null); setMsg(r.ok ? { ok: true, text: "Warden saved" } : { ok: false, text: r.error }); router.refresh(); }); }}>
      <Fld label="Warden" htmlFor="hw-who"><Select id="hw-who" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Nobody</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Fld>
      <StateButton type="submit" state={pending ? "working" : "ready"} ready="Save" working="Saving" done="Saved" disabled={who === String(h.warden_staff_id ?? "")} />
      <Say m={msg} />
    </form>
  );
}
