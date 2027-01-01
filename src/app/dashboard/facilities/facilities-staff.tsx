"use client";
// Rooms and repairs for the staff: my bookings and the problems I reported, each one table. Booking a room and reporting a problem
// open at the side. A student reports only for their own hostel room, on the page itself.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Btn, Fld, Input, Note, Select, Textarea } from "@/ui/parts";
import { ConfirmDialog, Icon, Sign, StateButton } from "@/ui/kit";
import { Facts, Records } from "@/components/student/record-list";
import { bookRoom, cancelBooking, reportProblem, requestStep, sendBookingMessage } from "./actions";
import { CATEGORIES, PHOTO_MAX, PHOTO_TYPES, type Busy, type FacilityOpt, type MyBooking, type MyRequest } from "./shared";

type Msg = { ok: boolean; text: string } | null;
const Say = ({ m }: { m: Msg }) => (m ? <Note ok={m.ok}>{m.text}</Note> : null);
const when = (s: string) => new Date(s).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const dayOf = (s: string) => new Date(s).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short" });
const time = (s: string) => new Date(s).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
const notOver = (ts: string) => new Date(ts).getTime() > Date.now();
const iso = (day: string, hm: string) => new Date(`${day}T${hm}:00+05:30`).toISOString();
const KIND: Record<string, string> = { classroom: "Classroom", lab: "Lab", hall: "Hall", auditorium: "Auditorium", seminar: "Seminar room", meeting: "Meeting room", sports: "Sports", library: "Library", office: "Office", hostel: "Hostel", other: "Other" };
const URGENT: [string, string][] = [["low", "Can wait"], ["normal", "Normal"], ["high", "Soon, today"], ["urgent", "Urgent, unsafe"]];
const sign = (kind: "ok" | "no", words: string) => <span className="kc-word"><Sign kind={kind} size={18} />{words}</span>;

/** The room and the day first, so what is taken shows before the times are chosen. */
export function BookRoom({ facilities, facilityId, day, busy }: { facilities: FacilityOpt[]; facilityId: number; day: string; busy: Busy[] }) {
  const router = useRouter();
  const [f, setF] = useState({ from: "09:00", to: "10:00", purpose: "", weeks: 0, people: "" });
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const fac = facilities.find((x) => x.id === facilityId);
  const go = (id: number, d: string) => { setMsg(null); router.replace(`?facility=${id}&day=${d}`, { scroll: false }); };
  const ok = !!fac && /^\d{4}-\d{2}-\d{2}$/.test(day) && f.to > f.from && f.purpose.trim().length >= 2;
  if (!facilities.length) return <p>No rooms to book yet. Your facilities team will add them.</p>;
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => {
      e.preventDefault();
      if (!ok || !fac) return;
      start(async () => {
        const r = await bookRoom(fac.id, iso(day, f.from), iso(day, f.to), f.purpose, f.weeks, f.people ? Number(f.people) : null);
        setMsg(r.ok ? { ok: true, text: r.message ?? "Booked" } : { ok: false, text: r.error });
        if (r.ok) { setF({ ...f, purpose: "", weeks: 0, people: "" }); router.refresh(); }
      });
    }}>
      <Fld label={facilities.some((x) => x.is_equipment) ? "Room or equipment" : "Room or hall"} htmlFor="bk-room"><Select required id="bk-room" value={facilityId || ""} onChange={(e) => go(Number(e.target.value), day)}>
        <option value="">Choose</option>{facilities.map((x) => <option key={x.id} value={x.id}>{x.name}, {x.is_equipment ? "equipment" : (KIND[x.kind] ?? x.kind).toLowerCase()}{x.capacity ? `, ${x.capacity} seats` : ""}</option>)}</Select></Fld>
      <Fld label="Day" htmlFor="bk-day"><Input required id="bk-day" type="date" value={day} onChange={(e) => e.target.value && go(facilityId, e.target.value)} /></Fld>
      {fac && (
        <>
          {fac.open_from && <p>Open {fac.open_from.slice(0, 5)} to {fac.open_to?.slice(0, 5)}</p>}
          {busy.length === 0 ? <p className="kc-fine"><Sign kind="ok" size={18} />Free all day</p> : (
            <Facts facts={busy.map((b) => [`${time(b.starts_at)} to ${time(b.ends_at)}`, `${b.mine ? `You, ${b.purpose ?? ""}` : b.purpose ? `${b.booked_for ?? ""}, ${b.purpose}` : "Taken"}${b.status === "requested" ? " (waiting for approval)" : ""}`])} />
          )}
          <div className="grid grid-cols-2 gap-3">
            <Fld label="From" htmlFor="bk-from"><Input required id="bk-from" type="time" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Fld>
            <Fld label="To" htmlFor="bk-to" error={f.to <= f.from ? "The end must be after the start." : null}><Input required id="bk-to" type="time" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Fld>
          </div>
          <Fld label="What for" htmlFor="bk-why"><Input required minLength={2} id="bk-why" maxLength={300} value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })} /></Fld>
          <div className="grid grid-cols-2 gap-3">
            <Fld label="Repeat" htmlFor="bk-rep"><Select id="bk-rep" value={f.weeks} onChange={(e) => setF({ ...f, weeks: Number(e.target.value) })}><option value={0}>Only this day</option>{[1, 2, 3, 4, 6, 8, 12, 16].map((n) => <option key={n} value={n}>{n} more week{n > 1 ? "s" : ""}</option>)}</Select></Fld>
            <Fld label="People" htmlFor="bk-n"><Input id="bk-n" type="number" min={1} value={f.people} onChange={(e) => setF({ ...f, people: e.target.value })} /></Fld>
          </div>
          {fac.needs_approval && <p>The facilities desk approves this room. You are told the decision.</p>}
          <StateButton type="submit" state={pending ? "working" : "ready"} ready={fac.needs_approval ? "Ask for the room" : "Book"} working="Booking" done="Booked" disabled={!ok} />
        </>
      )}
      <Say m={msg} />
    </form>
  );
}

const BOOKED = (b: MyBooking) => (b.status === "approved" ? sign("ok", "Booked") : b.status === "declined" ? sign("no", "Declined") : b.status === "requested" ? "Waiting for approval" : "Cancelled");
export function MyBookings({ rows }: { rows: MyBooking[] }) {
  const series = new Map<string, number>();
  rows.forEach((b) => series.set(b.series_id, (series.get(b.series_id) ?? 0) + 1));
  return (
    <Records art="hostel-empty" label="My bookings" title="My bookings" none="No rooms booked."
      columns={[{ label: "Room", width: "22%" }, { label: "Day", width: "15%" }, { label: "Time", width: "18%" }, { label: "For" }, { label: "Status", width: "19%" }]}
      rows={rows.map((b) => ({
        id: b.id, name: b.facility?.name ?? "Room", cells: [b.facility?.name ?? "Room", dayOf(b.starts_at), `${time(b.starts_at)} to ${time(b.ends_at)}`, b.purpose, <span key="s">{BOOKED(b)}</span>],
        body: <><Facts facts={[["Status", BOOKED(b)], ["Day", dayOf(b.starts_at)], ["Time", `${time(b.starts_at)} to ${time(b.ends_at)}`], ["For", b.purpose], ["Note", b.decision_note]]} />
          <BookingMessages b={b} /></>,
        foot: ["requested", "approved"].includes(b.status) && notOver(b.ends_at) ? <CancelBooking id={b.id} many={(series.get(b.series_id) ?? 0) > 1} /> : undefined,
      }))} />
  );
}
// short messages with the facilities desk, until the booking is over (1138)
function BookingMessages({ b }: { b: MyBooking }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const open = ["requested", "approved"].includes(b.status) && notOver(b.ends_at);
  const list = b.messages ?? [];
  if (!open && !list.length) return null;
  const send = () => start(async () => { const r = await sendBookingMessage(b.id, text); setMsg(r.ok ? null : { ok: false, text: r.error }); if (r.ok) { setText(""); router.refresh(); } });
  return (
    <div>
      <h3 className="mb-3 text-[15.5px] font-semibold">Messages with the facilities desk</h3>
      {list.length > 0 && <ul className="mb-3 space-y-2">{list.map((m) => <li key={m.id} className="rounded-[8px] bg-panel px-4 py-2.5"><span className="block font-semibold">{m.mine ? "You" : m.name}, {when(m.at)}</span><span className="whitespace-pre-line">{m.body}</span></li>)}</ul>}
      {open && (
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send(); }}>
          <Fld label="Message" htmlFor={`bm-${b.id}`}><Textarea id={`bm-${b.id}`} rows={2} maxLength={600} value={text} onChange={(e) => setText(e.target.value)} /></Fld>
          <Btn type="submit" className="self-start" disabled={pending || !text.trim()}>Send</Btn>
        </form>
      )}
      <Say m={msg} />
    </div>
  );
}
function CancelBooking({ id, many }: { id: number; many: boolean }) {
  const router = useRouter();
  const [ask, setAsk] = useState<"one" | "all" | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const run = () => start(async () => { const r = await cancelBooking(id, ask === "all"); setAsk(null); setMsg(r.ok ? { ok: true, text: r.message ?? "Cancelled" } : { ok: false, text: r.error }); router.refresh(); });
  return (
    <>
      <Say m={msg} />
      <Btn kind="danger" onClick={() => setAsk("one")}>Cancel booking</Btn>
      {many && <Btn onClick={() => setAsk("all")}>Cancel this and later</Btn>}
      <ConfirmDialog open={!!ask} onClose={() => setAsk(null)} onConfirm={run} busy={pending} title={ask === "all" ? "Cancel this booking and the later weeks?" : "Cancel this booking?"} confirm="Cancel booking" keep="Keep it" />
    </>
  );
}

export function ReportProblem({ facilities, room }: { facilities: FacilityOpt[]; /** a student's own hostel room: no other place can be chosen */ room?: { id: number } }) {
  const router = useRouter();
  const blank = { title: "", category: "electrical", priority: "normal", description: "", facilityId: 0, location: "" };
  const [f, setF] = useState(blank);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoKey, setPhotoKey] = useState(0);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const photoBad = !!photo && (!PHOTO_TYPES.includes(photo.type) || photo.size > PHOTO_MAX);
  const ready = f.title.trim().length >= 3 && (!!room || f.facilityId > 0 || f.location.trim().length >= 2) && !photoBad;
  const send = () => start(async () => {
    const r = await reportProblem({ ...f, facilityId: f.facilityId || null, hostelRoomId: room?.id ?? null });
    if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
    let text = r.message ?? "Reported";
    if (photo && r.id) {
      const body = new FormData();
      body.set("request", String(r.id));
      body.set("photo", photo);
      const up = await fetch("/api/facilities/photo", { method: "POST", body }).then((x) => x.json() as Promise<{ ok: boolean; error?: string }>).catch(() => ({ ok: false, error: "The upload failed." }));
      text = up.ok ? `${text} Photo added.` : `${text} The photo was not added: ${up.error ?? "try again later"}`;
    }
    setMsg({ ok: true, text });
    setF(blank); setPhoto(null); setPhotoKey((k) => k + 1); router.refresh();
  });
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); if (ready) send(); }}>
      <Fld label="What is wrong" htmlFor="rp-title"><Input required minLength={3} id="rp-title" maxLength={160} placeholder="Ceiling fan not working" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Fld>
      <Fld label="Kind" htmlFor="rp-kind"><Select required id="rp-kind" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Fld>
      {!room && <>
      <Fld label="Room" htmlFor="rp-room"><Select id="rp-room" value={f.facilityId || ""} onChange={(e) => setF({ ...f, facilityId: Number(e.target.value) || 0 })}><option value="">Not in the list</option>{facilities.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Fld>
      <Fld label="Where exactly" htmlFor="rp-where"><Input required={!f.facilityId} id="rp-where" maxLength={200} placeholder={f.facilityId ? "Near the door" : "Block B, 2nd floor corridor"} value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} /></Fld>
      </>}
      <Fld label="How urgent" htmlFor="rp-urgent"><Select required id="rp-urgent" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>{URGENT.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Fld>
      <Fld label="More detail" htmlFor="rp-more"><Textarea id="rp-more" rows={2} maxLength={2000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Fld>
      <Fld label="Photo" htmlFor="rp-photo" error={photoBad ? "Use a JPEG, PNG or WebP picture up to 4 MB." : null}><input key={photoKey} id="rp-photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="block min-h-10 w-full text-[14px]" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} /></Fld>
      <StateButton type="submit" state={pending ? "working" : "ready"} ready="Report" working="Sending" done="Reported" disabled={!ready} />
      <Say m={msg} />
    </form>
  );
}

const FIXING: Record<string, string> = { new: "Reported", assigned: "Assigned", in_progress: "Being fixed", on_hold: "On hold", closed: "Closed", cancelled: "Withdrawn" };
const repair = (q: MyRequest) => (q.status === "done" ? <span className="kc-word"><Icon name="warning-circle" size={18} />Fixed, please confirm</span> : q.status === "closed" ? sign("ok", "Closed") : FIXING[q.status] ?? q.status);
export function MyReports({ rows }: { rows: MyRequest[] }) {
  return (
    <Records label="Problems I reported" title="Problems I reported" none="Nothing reported yet." size={10}
      columns={[{ label: "Problem" }, { label: "Where", width: "24%" }, { label: "Reported", width: "18%" }, { label: "Status", width: "19%" }]}
      rows={rows.map((q) => ({
        id: q.id, name: q.title, cells: [q.title, q.location ?? "", when(q.created_at), <span key="s">{repair(q)}</span>],
        body: (
          <>
            <Facts facts={[["Status", repair(q)], ["Where", q.location], ["Reported", when(q.created_at)], ["Fixed", q.done_at && when(q.done_at)]]} />
            {q.log.length > 0 && <div><h3 className="mb-3 text-[15.5px] font-semibold">What was done</h3><ul className="space-y-2">{q.log.map((l, i) => <li key={i} className="rounded-[8px] bg-panel px-4 py-2.5"><span className="block font-semibold">{l.action}</span>{[when(l.at), l.by_name, l.note].filter(Boolean).join(", ")}</li>)}</ul></div>}
            {["done", "new", "closed"].includes(q.status) && <RepairStep q={q} />}
          </>
        ),
      }))} />
  );
}
function RepairStep({ q }: { q: MyRequest }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const step = (a: "close" | "reopen" | "withdraw") => start(async () => { const r = await requestStep(q.id, a, note); setMsg(r.ok ? { ok: true, text: r.message ?? "Saved" } : { ok: false, text: r.error }); if (r.ok) router.refresh(); });
  return (
    <div className="flex flex-col gap-5">
      {q.status === "done" && <Btn kind="primary" className="self-start" disabled={pending} onClick={() => step("close")}>It is fixed</Btn>}
      {q.status === "new" && <Btn className="self-start" disabled={pending} onClick={() => step("withdraw")}>Withdraw</Btn>}
      {(q.status === "done" || q.status === "closed") && (
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); step("reopen"); }}>
          <Fld label="What is still wrong" htmlFor={`rs-${q.id}`}><Input required minLength={3} id={`rs-${q.id}`} value={note} onChange={(e) => setNote(e.target.value)} /></Fld>
          <Btn type="submit" className="self-start" disabled={pending || note.trim().length < 3}>Not fixed</Btn>
        </form>
      )}
      <Say m={msg} />
    </div>
  );
}
