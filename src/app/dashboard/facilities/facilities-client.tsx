"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/field";
import { bookRoom, cancelBooking, reportProblem, requestStep } from "./actions";

type Msg = { ok: boolean; text: string } | null;
const Note = ({ m }: { m: Msg }) => (m ? <p role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</p> : null);
const when = (s: string) => new Date(s).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const time = (s: string) => new Date(s).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
const notOver = (ts: string) => new Date(ts).getTime() > Date.now();
const iso = (day: string, hm: string) => new Date(`${day}T${hm}:00+05:30`).toISOString();
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const PHOTO_MAX = 4 * 1024 * 1024;

export type FacilityOpt = { id: number; name: string; kind: string; capacity: number | null; needs_approval: boolean; building: string | null };
export type Busy = { id: number; starts_at: string; ends_at: string; status: string; mine: boolean; purpose: string | null; booked_for: string | null };
export type MyBooking = { id: number; series_id: string; starts_at: string; ends_at: string; status: string; purpose: string; decision_note: string | null; facility: { name: string } | null };
export type MyRequest = { id: number; title: string; category: string; priority: string; status: string; location: string | null; created_at: string; done_at: string | null;
  log: { at: string; action: string; note: string | null; by_name: string | null }[] };

const KIND: Record<string, string> = { classroom: "Classroom", lab: "Lab", hall: "Hall", auditorium: "Auditorium", seminar: "Seminar room", meeting: "Meeting room", sports: "Sports", library: "Library", office: "Office", hostel: "Hostel", other: "Other" };
const BSTATUS: Record<string, string> = { requested: "Waiting for approval", approved: "Booked", declined: "Declined", cancelled: "Cancelled" };
const RSTATUS: Record<string, string> = { new: "Reported", assigned: "Assigned", in_progress: "Being fixed", on_hold: "On hold", done: "Fixed (please confirm)", closed: "Closed", cancelled: "Withdrawn" };
export const CATEGORIES: [string, string][] = [["electrical", "Electrical (lights, fans, sockets)"], ["plumbing", "Plumbing (taps, toilets, leaks)"], ["carpentry", "Carpentry (doors, windows)"], ["furniture", "Furniture"], ["ac", "Air conditioning"], ["it", "Computers, projector, Wi-Fi"], ["civil", "Walls, floor, roof"], ["cleaning", "Cleaning"], ["pest", "Pests"], ["security", "Locks and security"], ["other", "Something else"]];

// Book a room or hall: pick it and the day to see what is taken, then the times.
export function BookRoom({ facilities, facilityId, day, busy }: { facilities: FacilityOpt[]; facilityId: number; day: string; busy: Busy[] }) {
  const router = useRouter();
  const [f, setF] = useState({ from: "09:00", to: "10:00", purpose: "", weeks: 0, people: "" });
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const fac = facilities.find((x) => x.id === facilityId);
  const go = (id: number, d: string) => router.replace(`?facility=${id}&day=${d}`, { scroll: false });
  const ok = !!fac && /^\d{4}-\d{2}-\d{2}$/.test(day) && f.to > f.from && f.purpose.trim().length >= 2;
  return (
    <Card><CardHeader title="Book a room or hall" /><CardBody className="space-y-3 text-[13px]">
      {facilities.length === 0 ? <p className="text-ink-500">No rooms to book yet. The facilities team adds them.</p> : <>
        <div className="flex flex-wrap items-end gap-2">
          <label>Room or hall<Select required className="mt-1 h-8" aria-label="Room or hall" value={facilityId || ""} onChange={(e) => go(Number(e.target.value), day)}>
            <option value="">Choose</option>
            {facilities.map((x) => <option key={x.id} value={x.id}>{x.name}{x.capacity ? ` (${x.capacity})` : ""} {KIND[x.kind] ?? x.kind}</option>)}
          </Select></label>
          <label>Day<Input required type="date" className="mt-1 h-8" aria-label="Day" value={day} onChange={(e) => e.target.value && go(facilityId, e.target.value)} /></label>
        </div>
        {fac && <>
          <div>
            <p className="font-medium text-ink-900">Taken that day</p>
            {busy.length === 0 ? <p className="text-ink-500">Free all day.</p> : (
              <ul className="mt-1 space-y-0.5">{busy.map((b) => (
                <li key={b.id} className={b.mine ? "text-ink-900" : "text-ink-700"}>{time(b.starts_at)} to {time(b.ends_at)}: {b.mine ? `you, ${b.purpose ?? ""}` : b.purpose ? `${b.booked_for ?? ""}, ${b.purpose}` : "booked"}{b.status === "requested" ? " (waiting for approval)" : ""}</li>))}</ul>)}
          </div>
          {fac.needs_approval && <p className="text-ink-500">{fac.name} needs approval from the facilities desk; you are told the decision.</p>}
          <div className="flex flex-wrap items-end gap-2">
            <label>From<Input required type="time" className="mt-1 h-8" aria-label="From" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label>
            <label>To<Input required type="time" className="mt-1 h-8" aria-label="To" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
            <label className="min-w-56 flex-1">What for<Input required className="mt-1 h-8" aria-label="What the booking is for" maxLength={300} value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })} /></label>
            <label>People<Input type="number" min={1} className="mt-1 h-8 w-20" aria-label="Number of people" value={f.people} onChange={(e) => setF({ ...f, people: e.target.value })} /></label>
            <label>Repeat<Select className="mt-1 h-8" aria-label="Repeat weekly" value={f.weeks} onChange={(e) => setF({ ...f, weeks: Number(e.target.value) })}>
              <option value={0}>Once</option>{[1, 2, 3, 4, 6, 8, 12, 16].map((n) => <option key={n} value={n}>Weekly, {n} more week{n > 1 ? "s" : ""}</option>)}
            </Select></label>
            <Button size="sm" disabled={pending || !ok} onClick={() => start(async () => {
              const r = await bookRoom(fac.id, iso(day, f.from), iso(day, f.to), f.purpose, f.weeks, f.people ? Number(f.people) : null);
              setMsg(r.ok ? { ok: true, text: r.message ?? "Booked." } : { ok: false, text: r.error });
              if (r.ok) { setF({ ...f, purpose: "", weeks: 0, people: "" }); router.refresh(); }
            })}>{fac.needs_approval ? "Ask for it" : "Book"}</Button>
          </div>
          {f.to <= f.from && <p role="alert" className="text-[12px] text-down">The end must be after the start.</p>}
        </>}
        <Note m={msg} />
      </>}
    </CardBody></Card>
  );
}

export function MyBookings({ rows }: { rows: MyBooking[] }) {
  const router = useRouter();
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const series = new Map<string, number>();
  rows.forEach((b) => series.set(b.series_id, (series.get(b.series_id) ?? 0) + 1));
  const cancel = (id: number, all: boolean) => start(async () => { const r = await cancelBooking(id, all); setMsg(r.ok ? { ok: true, text: r.message ?? "Cancelled." } : { ok: false, text: r.error }); router.refresh(); });
  return (
    <Card><CardHeader title="My bookings" /><CardBody className="p-0 text-[13px]">
      <div className="px-4 pt-2"><Note m={msg} /></div>
      {rows.length === 0 ? <p className="px-4 py-3 text-ink-500">No bookings coming up.</p> : (
        <table className="w-full"><tbody>{rows.map((b) => {
          const live = ["requested", "approved"].includes(b.status) && notOver(b.ends_at);
          return (
            <tr key={b.id} className="border-t border-hair first:border-t-0">
              <td className="px-4 py-1.5"><b>{b.facility?.name}</b> {b.purpose}<span className="block text-[12px] text-ink-500">{when(b.starts_at)} to {time(b.ends_at)}</span></td>
              <td className="px-2 py-1.5">{BSTATUS[b.status] ?? b.status}{b.decision_note ? ` (${b.decision_note})` : ""}</td>
              <td className="whitespace-nowrap px-4 py-1.5 text-right">{live && <>
                <button type="button" disabled={pending} className="text-[12px] text-ink-500 hover:text-down" onClick={() => cancel(b.id, false)}>cancel</button>
                {(series.get(b.series_id) ?? 0) > 1 && <button type="button" disabled={pending} className="ml-3 text-[12px] text-ink-500 hover:text-down" onClick={() => cancel(b.id, true)}>cancel this and later</button>}
              </>}</td>
            </tr>);
        })}</tbody></table>)}
    </CardBody></Card>
  );
}

// Report a problem. Staff: choose a room from the list or say where; a student: their own hostel room only.
export function ReportProblem({ facilities, room }: { facilities: FacilityOpt[]; room: { id: number; label: string } | null }) {
  const router = useRouter();
  const blank = { title: "", category: "electrical", priority: "normal", description: "", facilityId: 0, location: "" };
  const [f, setF] = useState(blank);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoKey, setPhotoKey] = useState(0);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const where = room ? true : f.facilityId > 0 || f.location.trim().length >= 2;
  const photoBad = !!photo && (!PHOTO_TYPES.includes(photo.type) || photo.size > PHOTO_MAX);
  return (
    <Card><CardHeader title={room ? `Report a problem in ${room.label}` : "Report a problem"} /><CardBody className="space-y-2 text-[13px]">
      <div className="flex flex-wrap items-end gap-2">
        <label>What kind<Select required className="mt-1 h-8" aria-label="Kind of problem" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
          {CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></label>
        <label>How urgent<Select required className="mt-1 h-8" aria-label="How urgent" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>
          <option value="low">Can wait</option><option value="normal">Normal</option><option value="high">Soon (today)</option><option value="urgent">Urgent (unsafe)</option></Select></label>
        {!room && <>
          <label>Room<Select className="mt-1 h-8" aria-label="Room" value={f.facilityId || ""} onChange={(e) => setF({ ...f, facilityId: Number(e.target.value) || 0 })}>
            <option value="">Not in the list</option>{facilities.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></label>
          <label className="min-w-48 flex-1">Where exactly<Input required={!f.facilityId} className="mt-1 h-8" aria-label="Where exactly" maxLength={200} placeholder={f.facilityId ? "Optional, e.g. near the door" : "e.g. Block B, 2nd floor corridor"} value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} /></label>
        </>}
      </div>
      <label className="block">In a few words<Input required className="mt-1 h-8" aria-label="Problem in a few words" maxLength={160} placeholder="e.g. Ceiling fan not working" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
      <label className="block">More detail (optional)<Textarea className="mt-1" rows={2} aria-label="More detail" maxLength={2000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
      <label className="block">Photo (optional)
        <input key={photoKey} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" aria-label="Photo of the problem" className="mt-1 block text-[12px]"
          onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
        {photoBad && <span role="alert" className="mt-0.5 block text-[12px] text-down">Use a JPEG, PNG or WebP picture up to 4 MB.</span>}
      </label>
      <div className="flex items-center gap-3">
        <Button size="sm" disabled={pending || f.title.trim().length < 3 || !where || photoBad} onClick={() => start(async () => {
          const r = await reportProblem({ ...f, facilityId: f.facilityId || null, hostelRoomId: room?.id ?? null });
          if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
          let text = r.message ?? "Reported.";
          if (photo && r.id) {
            const body = new FormData();
            body.set("request", String(r.id));
            body.set("photo", photo);
            const up = await fetch("/api/facilities/photo", { method: "POST", body }).then((x) => x.json() as Promise<{ ok: boolean; error?: string }>).catch(() => ({ ok: false, error: "The upload failed." }));
            text = up.ok ? `${text} Photo added.` : `${text} The photo was not added: ${up.error ?? "try again later"}`;
          }
          setMsg({ ok: true, text });
          setF(blank); setPhoto(null); setPhotoKey((k) => k + 1); router.refresh();
        })}>Report</Button>
        <Note m={msg} />
      </div>
    </CardBody></Card>
  );
}

export function MyReports({ rows }: { rows: MyRequest[] }) {
  const router = useRouter();
  const [note, setNote] = useState<Record<number, string>>({});
  const [open, setOpen] = useState<number | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const step = (id: number, a: "close" | "reopen" | "withdraw") => start(async () => { const r = await requestStep(id, a, note[id] ?? ""); setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error }); if (r.ok) router.refresh(); });
  return (
    <Card><CardHeader title="Problems I reported" /><CardBody className="space-y-2 text-[13px]">
      <Note m={msg} />
      {rows.length === 0 ? <p className="text-ink-500">Nothing reported yet.</p> : rows.map((q) => (
        <div key={q.id} className="border-t border-hair pt-2 first:border-0 first:pt-0">
          <div className="flex flex-wrap items-center gap-2">
            <b>{q.title}</b><span className="text-ink-500">{q.location ?? ""} {when(q.created_at)}</span>
            <span className={q.status === "done" ? "font-medium text-up" : "text-ink-700"}>{RSTATUS[q.status] ?? q.status}</span>
            <button type="button" className="text-[12px] text-ink-500 underline-offset-2 hover:underline" onClick={() => setOpen(open === q.id ? null : q.id)}>{open === q.id ? "hide" : "history"}</button>
          </div>
          {open === q.id && <ul className="mt-1 space-y-0.5 text-[12px] text-ink-700">{q.log.map((l, i) => <li key={i}>{when(l.at)}: {l.action}{l.by_name ? ` (${l.by_name})` : ""}{l.note ? `: ${l.note}` : ""}</li>)}</ul>}
          {(q.status === "done" || q.status === "new" || q.status === "closed") && (
            <div className="mt-1 flex flex-wrap items-center gap-2">
              {q.status === "done" && <Button size="sm" disabled={pending} onClick={() => step(q.id, "close")}>It is fixed</Button>}
              {(q.status === "done" || q.status === "closed") && <>
                <Input className="h-8 w-56 text-[12px]" aria-label={`What is still wrong with ${q.title}`} placeholder="What is still wrong" value={note[q.id] ?? ""} onChange={(e) => setNote({ ...note, [q.id]: e.target.value })} />
                <Button size="sm" variant="ghost" disabled={pending || (note[q.id] ?? "").trim().length < 3} onClick={() => step(q.id, "reopen")}>Not fixed</Button></>}
              {q.status === "new" && <button type="button" disabled={pending} className="text-[12px] text-ink-500 hover:text-down" onClick={() => step(q.id, "withdraw")}>withdraw</button>}
            </div>)}
        </div>))}
    </CardBody></Card>
  );
}
