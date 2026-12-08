"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { staffAct } from "../people-actions";

type Linked = { id: number; staff_id: number; name: string; code: string; designation: string | null; department: string | null; status: string | null; by: string; exited: boolean };
type Offer = { id: number; name: string; code: string | null; detail: string | null; rehire_staff_id?: number | null; rehire_staff_name?: string | null };
type Free = { id: number; name: string; code: string | null };
export type StaffPanel = { can_manage: boolean; on?: boolean; linked?: Linked[]; offers?: Offer[]; free?: Free[]; waiting_other?: number };
type Res = { ok: true; message: string } | { ok: false; error: string };

const BY: Record<string, string> = { code: "employee code", login: "same sign-in", office: "confirmed by the office" };
const ROLES: [string, string][] = [["subject_teacher", "Subject teacher"], ["class_teacher", "Class teacher"], ["office", "Office"], ["transport", "Transport"], ["support", "Support"]];
const sel = "h-8 max-w-[220px] rounded-sm border border-hair bg-surface px-2 text-[13px] text-ink-900";

function OfferRow({ o, free, busy, run }: { o: Offer; free: Free[]; busy: boolean; run: (p: Promise<Res>) => void }) {
  const [staff, setStaff] = useState("");
  const [role, setRole] = useState("subject_teacher");
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <span className="min-w-0">
        <span className="block text-[14px] font-medium text-ink-900">{o.name}{o.code ? <span className="ml-2 text-[12.5px] font-normal text-ink-500">{o.code}</span> : null}</span>
        {o.detail && <span className="block text-[12.5px] text-ink-500">{o.detail}</span>}
      </span>
      <span className="flex flex-wrap items-center gap-2">
        {o.rehire_staff_id ? (
          <Button size="sm" disabled={busy} onClick={() => run(staffAct("pair", { offer: o.id, staff: o.rehire_staff_id! }))}>
            Rehire: link to {o.rehire_staff_name ?? "earlier record"}
          </Button>
        ) : null}
        <select required className={sel} value={staff} onChange={(e) => setStaff(e.target.value)} aria-label="Existing staff member">
          <option value="">Link to existing staff…</option>
          {free.map((f) => <option key={f.id} value={f.id}>{f.name}{f.code ? ` (${f.code})` : ""}</option>)}
        </select>
        <Button size="sm" variant="subtle" disabled={busy || !staff} onClick={() => run(staffAct("pair", { offer: o.id, staff: Number(staff) }))}>Link</Button>
        <select className={sel} value={role} onChange={(e) => setRole(e.target.value)} aria-label="Role for a new staff record">
          {ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <Button size="sm" disabled={busy} onClick={() => run(staffAct("add", { offer: o.id, role }))}>Add as staff</Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(staffAct("ignore", { offer: o.id }))}>Ignore</Button>
      </span>
    </li>
  );
}

export function StaffMatching({ panel }: { panel: StaffPanel }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (p: Promise<Res>) => start(async () => { const r = await p; setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error }); if (r.ok) router.refresh(); });
  const linked = panel.linked ?? [];
  const offers = panel.offers ?? [];
  const free = panel.free ?? [];
  if (!panel.on) return <p className="text-[14px] text-ink-500">The &ldquo;Staff from HR&rdquo; link is off. Switch it on in Settings &rsaquo; Linked products.</p>;
  return (
    <div className="max-w-4xl space-y-4">
      {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-[13.5px] text-up" : "text-[13.5px] text-down"}>{msg.text}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="subtle" disabled={busy} onClick={() => run(staffAct("match", {}))}>Find matches by code and sign-in</Button>
        <Button size="sm" variant="subtle" disabled={busy} onClick={() => run(staffAct("offer_all", {}))}>Show every HR employee not linked yet</Button>
      </div>

      <Card>
        <CardHeader title={`From HR, waiting for you (${offers.length})`} />
        {offers.length === 0 ? (
          <CardBody><p className="text-[13.5px] text-ink-500">Nothing waiting. New HR employees appear here for you to add or link.</p></CardBody>
        ) : (
          <ul className="divide-y divide-hair">{offers.map((o) => <OfferRow key={o.id} o={o} free={free} busy={busy} run={run} />)}</ul>
        )}
      </Card>

      <Card>
        <CardHeader title={`Linked at this campus (${linked.length})`} />
        {linked.length === 0 ? (
          <CardBody><p className="text-[13.5px] text-ink-500">No staff are linked yet.</p></CardBody>
        ) : (
          <ul className="divide-y divide-hair">
            {linked.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                <span className="min-w-0">
                  <span className="block text-[14px] text-ink-900">{l.name} <span className="ml-1 rounded-sm border border-hair px-1.5 py-0.5 text-[11.5px] text-ink-500">from HR</span>{l.exited ? <span className="ml-2 text-[12.5px] text-down">left</span> : null}</span>
                  <span className="block text-[12.5px] text-ink-500">{[l.code, l.designation, l.department].filter(Boolean).join(" ")} {BY[l.by] ?? l.by}</span>
                </span>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(staffAct("unpair", { link: l.id }))}>Unlink</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {(panel.waiting_other ?? 0) > 0 && <p className="text-[13px] text-ink-500">{panel.waiting_other} staff added here are waiting for HR to add or link them.</p>}
    </div>
  );
}
