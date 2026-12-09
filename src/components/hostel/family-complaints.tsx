"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { raiseComplaint } from "@/app/dashboard/hostel/family-actions";
import Link from "@/components/ui/hover-link";

// A resident or the family: tell the warden about a problem, or ask for a room change (Eternity Operations 0315).
// The hostel staff work on it in Operations; the family is told when it is resolved.
export type ComplaintRow = { id: number; kind: string; category: string; title: string; status: string; resolution: string | null; created_at: string; resolved_at: string | null };

type Msg = { ok: boolean; text: string } | null;
const CATS: [string, string][] = [["room", "Room"], ["electrical", "Electrical"], ["plumbing", "Plumbing"], ["cleaning", "Cleaning"], ["furniture", "Furniture"],
  ["internet", "Internet"], ["water", "Water"], ["security", "Security"], ["mess", "Mess"], ["roommate", "Roommate"], ["noise", "Noise"], ["other", "Other"]];
const STATUS: Record<string, string> = { open: "Open", in_progress: "Being looked at", resolved: "Resolved", closed: "Closed" };
const when = (s: string) => new Date(s).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });

export function FamilyComplaints({ studentId, rows }: { studentId: number; rows: ComplaintRow[] }) {
  const [f, setF] = useState({ kind: "complaint", category: "room", title: "", detail: "" });
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <div className="space-y-4 text-[13px]">
      {msg && <p role={msg.ok ? "status" : "alert"} className={`font-medium ${msg.ok ? "text-up" : "text-down"}`}>{msg.text}</p>}
      <Card>
        <CardHeader title="Tell the warden" />
        <CardBody className="flex flex-wrap items-end gap-2">
          <label>Kind<Select required className="mt-1 h-8" aria-label="Kind" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
            <option value="complaint">A problem</option><option value="room_change">Room change</option></Select></label>
          <label>About<Select required className="mt-1 h-8" aria-label="What it is about" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
            {CATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></label>
          <label className="min-w-[200px] flex-1">Title<Input required className="mt-1 h-8" aria-label="Title" maxLength={120} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
          {["roommate", "security", "other"].includes(f.category) && <p className="w-full text-[12px] text-ink-700">For ragging, bullying, harassment or anything you do not want hostel staff to read, raise it under <Link href="/dashboard/grievances" className="underline">Grievance</Link>. Only the committee sees it, and some kinds can be sent without your name.</p>}
          <label className="w-full">Details (optional)<Input className="mt-1 h-8" aria-label="Details" maxLength={1000} value={f.detail} onChange={(e) => setF({ ...f, detail: e.target.value })} /></label>
          <Button size="sm" disabled={pending || f.title.trim().length < 3} onClick={() => start(async () => {
            const r = await raiseComplaint(studentId, f.kind, f.category, f.title, f.detail);
            setMsg(r.ok ? { ok: true, text: r.message ?? "Sent." } : { ok: false, text: r.error });
            if (r.ok) { setF({ ...f, title: "", detail: "" }); router.refresh(); }
          })}>Send</Button>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Complaints and requests" />
        <CardBody className="p-0">
          {rows.length === 0 ? <p className="px-4 py-3 text-ink-500">None yet.</p> : (
            <table className="w-full"><tbody>{rows.map((c) => (
              <tr key={c.id} className="border-t border-hair first:border-t-0 align-top">
                <td className="px-4 py-1.5">{c.kind === "room_change" ? "Room change: " : ""}{c.title}
                  <span className="block text-[12px] text-ink-500">{CATS.find(([k]) => k === c.category)?.[1] ?? c.category} {when(c.created_at)}</span>
                  {c.resolution && <span className="block text-[12px] text-ink-700">{c.resolution}</span>}</td>
                <td className="px-4 py-1.5 text-right">{STATUS[c.status] ?? c.status}{c.resolved_at ? ` ${when(c.resolved_at)}` : ""}</td>
              </tr>))}</tbody></table>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
