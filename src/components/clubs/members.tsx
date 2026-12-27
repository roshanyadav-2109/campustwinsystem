"use client";
import { useState } from "react";
import { decideRequests, removeMember, setTitle } from "@/app/dashboard/clubs/actions";
import { day, Line, Records } from "@/components/student/records";
import { Btn, Fld, Input, Note, Textarea } from "@/ui/parts";
import { FactsTable, SidePanel } from "@/ui/kit";
import type { Act } from "./club";
import type { Club, Member, Request } from "./types";

export function Members({ club, act }: { club: Club; act: Act }) {
  const [tick, setTick] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null); // "m<id>" a member, "refuse" the ticked requests
  const [reason, setReason] = useState("");
  const [title, setName] = useState("");
  const runs = club.as === "runs" && !club.closed;
  const members = club.members ?? [], requests = club.requests ?? [];
  const now = members.find((m) => `m${m.id}` === open);
  const show = (k: string | null) => { if (act.pending) return; act.setProblem(null); setReason(""); setName(members.find((m) => `m${m.id}` === k)?.title ?? ""); setOpen(k); };
  const done = () => { setOpen(null); setTick(new Set()); setReason(""); };
  const picked = [...tick].map(Number).filter((id) => requests.some((r) => r.id === id));
  return (
    <div>
      {!!club.not_stayed && <Line>{club.not_stayed} from last year have not said they are staying on.</Line>}
      {requests.length > 0 && (
        <div className="mb-9">
          <Records<Request> title="Asking to join" named rows={requests} rowKey={(r) => String(r.id)} name={(r) => r.name} none="" page={50}
            tick={runs ? { can: () => true, on: tick, set: setTick } : undefined}
            bar={picked.length > 0 ? <div className="mb-4 flex flex-wrap items-center gap-3"><Btn kind="primary" disabled={act.pending} onClick={() => act.run(() => decideRequests(club.id, picked, true, ""), done)}>Accept {picked.length}</Btn><Btn disabled={act.pending} onClick={() => show("refuse")}>Refuse {picked.length}</Btn>{act.problem && open === null && <Note ok={false}>{act.problem}</Note>}</div> : undefined}
            cols={[{ head: "Name", cell: (r) => r.name, lead: true }, { head: "Class", cell: (r) => r.cls, width: "26%" }, { head: "Asked on", cell: (r) => day(r.asked), width: "20%" }]} />
        </div>
      )}
      <Records<Member> title="Members" named={requests.length > 0} rows={members} rowKey={(m) => `m${m.id}`} name={(m) => m.name} page={50}
        none={runs ? "No members yet. Open requests in Edit club so students can ask to join." : "No members yet."}
        open={open} onOpen={runs ? show : undefined}
        cols={[{ head: "Name", cell: (m) => m.name, lead: true }, { head: "Class", cell: (m) => m.cls, width: "26%" }, { head: "Office bearer", cell: (m) => m.title, width: "24%" }]} />
      <SidePanel open={open === "refuse"} title={`Refuse ${picked.length}`} onClose={() => show(null)}>
        <form noValidate className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); act.run(() => decideRequests(club.id, picked, false, reason), done); }}>
          <Fld label="Reason" htmlFor="cl-refuse"><Textarea id="cl-refuse" rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></Fld>
          {act.problem && <Note ok={false}>{act.problem}</Note>}
          <div><Btn type="submit" kind="primary" disabled={act.pending || !reason.trim()}>Refuse</Btn></div>
        </form>
      </SidePanel>
      <SidePanel open={!!now} title={now?.name ?? ""} onClose={() => show(null)}>
        {now && (
          <div className="flex flex-col gap-6">
            <FactsTable facts={[["Class", now.cls], ["Office bearer", now.title]]} />
            <form noValidate className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); act.run(() => setTitle(now.id, title), done); }}>
              <Fld label="Office bearer title" htmlFor="cl-title" hint="Empty for none"><Input id="cl-title" list="cl-titles" maxLength={60} value={title} onChange={(e) => setName(e.target.value)} /></Fld>
              <datalist id="cl-titles"><option value="President" /><option value="Secretary" /></datalist>
              <div><Btn type="submit" kind="primary" disabled={act.pending}>Save title</Btn></div>
            </form>
            <form noValidate className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); act.run(() => removeMember(now.id, reason), done); }}>
              <Fld label="Reason for removing" htmlFor="cl-remove"><Textarea id="cl-remove" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></Fld>
              <div><Btn type="submit" kind="danger" disabled={act.pending || !reason.trim()}>Remove from club</Btn></div>
            </form>
            {act.problem && <Note ok={false}>{act.problem}</Note>}
          </div>
        )}
      </SidePanel>
    </div>
  );
}
