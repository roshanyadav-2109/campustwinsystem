"use client";
// The hostel as a student or a school parent uses it: asking for a pass and telling the warden on the page, beside what is going on
// now, with everything asked in the table below. Wardens and the head use hostel-staff.tsx; the office passes.tsx.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/ui/hover-link";
import { nowMs } from "@/lib/clock";
import { useChosenChild } from "@/lib/chosen-child";
import { askPass, passStep } from "@/app/dashboard/hostel/pass-actions";
import { raiseComplaint } from "@/app/dashboard/hostel/family-actions";
import type { PassRow } from "@/components/hostel/passes";
import { AskButton } from "@/components/student/ask-button";
import { Facts, Records } from "@/components/student/record-list";
import { Face, Btn, Card, Fld, Input, Note, Select, Textarea } from "@/ui/parts";
import { Choices, Icon, Sign, StateButton } from "@/ui/kit";

type Msg = { ok: boolean; text: string } | null;
const Say = ({ m }: { m: Msg }) => (m ? <Note ok={m.ok}>{m.text}</Note> : null);
const when = (s: string) => new Date(s).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const day = (s: string) => new Date(s).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });
const fromLocal = (v: string) => new Date(`${v}:00+05:30`).toISOString();
const TWO = "mb-9 grid items-start gap-4 lg:grid-cols-[minmax(0,540px)_minmax(0,1fr)]";
const kindOf = (p: PassRow) => (p.kind === "home" ? "Going home" : "Outing");
const needsOk = (p: PassRow) => p.status === "pending" && !!p.needs_parent && !p.parent_ok_at;
const PASS: Record<string, string> = { pending: "Waiting for the warden", approved: "Approved", declined: "Declined", cancelled: "Cancelled", out: "Out now", back: "Back" };

export function FamilyPasses({ kids, passes, isParent }: { kids: { id: number; name: string }[]; passes: PassRow[]; isParent: boolean }) {
  const router = useRouter();
  const chosen = useChosenChild();
  const [picked, setPicked] = useState<number | null>(null);
  const child = picked ?? kids.find((k) => k.id === chosen)?.id ?? kids[0]?.id ?? 0;
  const [f, setF] = useState({ kind: "outing", reason: "", out: "", back: "" });
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const many = kids.length > 1;
  const nights = f.kind === "outing" && !!f.out && !!f.back && f.out.slice(0, 10) !== f.back.slice(0, 10);
  const state = (p: PassRow) => (needsOk(p) ? <span className="kc-word"><Icon name="warning-circle" size={18} />{isParent ? "Needs your OK" : "Waiting for a parent's OK"}</span>
    : p.status === "approved" ? <span className="kc-word"><Sign kind="ok" size={18} />Approved</span> : p.status === "declined" ? <span className="kc-word"><Sign kind="no" size={18} />Declined</span> : PASS[p.status] ?? p.status);
  const now = passes.filter((p) => ["out", "approved", "pending"].includes(p.status) && (p.status === "out" || new Date(p.back_by).getTime() > nowMs())).slice(0, 3);
  const give = (p: PassRow) => start(async () => { const r = await passStep(p.id, "parent_ok"); setMsg(r.ok ? { ok: true, text: "Your OK is sent to the warden" } : { ok: false, text: r.error }); router.refresh(); });
  const refuse = (p: PassRow) => <AskButton label="Say no" ask="Say no to this pass?" confirm="Say no" act={() => passStep(p.id, "parent_no")} />;
  return (
    <div>
      <div className={TWO}>
        <Card title="Ask for a pass">
          <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (nights) return; start(async () => { const r = await askPass(child, f.kind, f.reason, fromLocal(f.out), fromLocal(f.back)); setMsg(r.ok ? { ok: true, text: r.message ?? "Sent" } : { ok: false, text: r.error }); if (r.ok) { setF({ ...f, reason: "", out: "", back: "" }); router.refresh(); } }); }}>
            {many && <Fld label="Student" htmlFor="ps-kid"><Select id="ps-kid" required value={child} onChange={(e) => setPicked(Number(e.target.value))}>{kids.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</Select></Fld>}
            <Choices label="Kind of pass" value={f.kind} onChange={([v]) => setF({ ...f, kind: v })} options={[{ value: "outing", label: "Outing, back the same day" }, { value: "home", label: "Going home" }]} />
            <div className="grid grid-cols-2 gap-3">
              <Fld label="Leaving" htmlFor="ps-out"><Input id="ps-out" required type="datetime-local" value={f.out} onChange={(e) => setF({ ...f, out: e.target.value })} /></Fld>
              <Fld label="Back by" htmlFor="ps-back"><Input id="ps-back" required type="datetime-local" min={f.out || undefined} value={f.back} onChange={(e) => setF({ ...f, back: e.target.value })} /></Fld>
              {nights && <p role="alert" className="kc-warn col-span-2"><Icon name="warning-circle" size={18} />An outing returns the same day. For a night away, choose Going home.</p>}
            </div>
            <Fld label="Reason" htmlFor="ps-why"><Input id="ps-why" required minLength={3} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Fld>
            <StateButton type="submit" state={pending ? "working" : "ready"} ready="Send to the warden" working="Sending" done="Sent" disabled={!child || !f.out || !f.back || f.reason.trim().length < 3 || nights} />
            <Say m={msg} />
          </form>
        </Card>
        {now.length > 0 && (
          <Card title="Now">
            <ul className="space-y-2">{now.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 rounded-[8px] bg-white px-4 py-3">
                <span className="min-w-0 flex-1"><b className="block font-semibold">{kindOf(p)}{many && p.student ? `, ${p.student.full_name}` : ""}</b>{when(p.out_at)} to {when(p.back_by)}</span>
                {isParent && needsOk(p) ? <span className="flex flex-wrap items-center gap-2"><Btn disabled={pending} onClick={() => give(p)}>Give your OK</Btn>{refuse(p)}</span> : state(p)}
              </li>))}</ul>
          </Card>
        )}
      </div>
      <Records label="Passes" title="Passes" none="No passes yet." size={10}
        columns={[{ label: "Leaving", width: "17%" }, { label: "Back by", width: "17%" }, ...(many ? [{ label: "Student", width: "16%" }] : []), { label: "Kind", width: "14%" }, { label: "Reason" }, { label: "Status", width: "21%" }]}
        rows={passes.map((p) => ({ id: p.id, name: `${kindOf(p)}, ${when(p.out_at)}`, cells: [when(p.out_at), when(p.back_by), ...(many ? [p.student ? <span key="p" className="flex items-center gap-3"><Face name={p.student.full_name} photo={p.student.photo_path} gender={p.student.gender} size={28} />{p.student.full_name}</span> : ""] : []), kindOf(p), p.reason, <span key="s">{state(p)}</span>],
          body: <><Facts facts={[["Status", state(p)], ["Warden's note", p.decision_note], ["Student", many && p.student?.full_name], ["Leaving", when(p.out_at)], ["Back by", when(p.back_by)], ["Reason", p.reason], ["Left", p.left_at && when(p.left_at)], ["Came back", p.returned_at && when(p.returned_at)]]} />
            {isParent && needsOk(p) && <div className="flex flex-wrap items-center gap-2"><Btn kind="primary" disabled={pending} onClick={() => give(p)}>Give your OK</Btn>{refuse(p)}</div>}</>,
          foot: ["pending", "approved"].includes(p.status) ? <AskButton label="Cancel this pass" ask="Cancel this pass?" confirm="Cancel the pass" act={() => passStep(p.id, "cancel")} /> : undefined }))} />
    </div>
  );
}

export type ComplaintRow = { id: number; kind: string; category: string; title: string; status: string; resolution: string | null; created_at: string; resolved_at: string | null };
const CATS: [string, string][] = [["room", "Room"], ["electrical", "Electrical"], ["plumbing", "Plumbing"], ["cleaning", "Cleaning"], ["furniture", "Furniture"],
  ["internet", "Internet"], ["water", "Water"], ["security", "Security"], ["mess", "Mess"], ["roommate", "Roommate"], ["noise", "Noise"], ["other", "Other"]];
const STATUS: Record<string, string> = { open: "Sent", in_progress: "Being looked at", resolved: "Resolved", closed: "Closed" };

/** Tell the warden about a problem, or ask for a room change. The hostel staff work on it in Operations. */
export function FamilyComplaints({ studentId, rows }: { studentId: number; rows: ComplaintRow[] }) {
  const router = useRouter();
  const [f, setF] = useState({ kind: "complaint", category: "room", title: "", detail: "" });
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const about = (c: ComplaintRow) => CATS.find(([k]) => k === c.category)?.[1] ?? c.category;
  const state = (c: ComplaintRow) => (["resolved", "closed"].includes(c.status) ? <span className="kc-word"><Sign kind="ok" size={18} />{STATUS[c.status]}</span> : STATUS[c.status] ?? c.status);
  const open = rows.filter((c) => ["open", "in_progress"].includes(c.status));
  return (
    <div>
      <div className={TWO}>
        <Card title="Tell the warden">
          <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await raiseComplaint(studentId, f.kind, f.category, f.title, f.detail); setMsg(r.ok ? { ok: true, text: r.message ?? "Sent" } : { ok: false, text: r.error }); if (r.ok) { setF({ ...f, title: "", detail: "" }); router.refresh(); } }); }}>
            <Choices label="Kind" value={f.kind} onChange={([v]) => setF({ ...f, kind: v })} options={[{ value: "complaint", label: "A problem" }, { value: "room_change", label: "Room change" }]} />
            <Fld label="About" htmlFor="fc-cat"><Select id="fc-cat" required value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{CATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Fld>
            {["roommate", "security", "other"].includes(f.category) && <p>For ragging, bullying, harassment or anything you do not want hostel staff to read, use <Link href="/dashboard/grievances" className="underline underline-offset-3">Grievance</Link>. Only the committee sees it, and some kinds can be sent without your name.</p>}
            <Fld label={f.kind === "room_change" ? "What you ask for" : "What is wrong"} htmlFor="fc-title"><Input id="fc-title" required minLength={3} maxLength={120} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Fld>
            <Fld label="Details" htmlFor="fc-more"><Textarea id="fc-more" rows={3} maxLength={1000} value={f.detail} onChange={(e) => setF({ ...f, detail: e.target.value })} /></Fld>
            <StateButton type="submit" state={pending ? "working" : "ready"} ready="Send" working="Sending" done="Sent" disabled={f.title.trim().length < 3} />
            <Say m={msg} />
          </form>
        </Card>
        {open.length > 0 && <Card title="Not solved yet"><ul className="space-y-2">{open.slice(0, 4).map((c) => <li key={c.id} className="flex items-center gap-3 rounded-[8px] bg-white px-4 py-3"><span className="min-w-0 flex-1"><b className="block font-semibold">{c.title}</b>{about(c)}, {day(c.created_at)}</span>{STATUS[c.status]}</li>)}</ul></Card>}
      </div>
      <Records label="Sent to the warden" title="Sent to the warden" none="Nothing sent yet." size={10}
        columns={[{ label: "Sent", width: "15%" }, { label: "What" }, { label: "About", width: "15%" }, { label: "Kind", width: "15%", wide: true }, { label: "Status", width: "18%" }]}
        rows={rows.map((c) => ({ id: c.id, name: c.title, cells: [day(c.created_at), c.title, about(c), c.kind === "room_change" ? "Room change" : "Problem", <span key="s">{state(c)}</span>],
          body: <Facts facts={[["Status", state(c)], ["What was done", c.resolution], ["Kind", c.kind === "room_change" ? "Room change" : "Problem"], ["About", about(c)], ["Sent", day(c.created_at)], ["Solved", c.resolved_at && day(c.resolved_at)]]} /> }))} />
    </div>
  );
}
