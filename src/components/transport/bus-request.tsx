"use client";
// Not on the bus yet: ask for a route and stop, and follow the answer (1127).
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { askForBus, cancelBusRequest } from "@/app/dashboard/transport/request-actions";
import { AskButton } from "@/components/student/ask-button";
import { Facts } from "@/components/student/record-list";
import { Card, Fld, Note, Select } from "@/ui/parts";
import { StateButton } from "@/ui/kit";

export type BusOptions = {
  allowed: boolean; riding?: boolean;
  request?: { id: number; status: string; reason: string | null; route: string; pickup: string; drop: string; on: string } | null;
  routes?: { id: number; name: string; fee: number | null; stops: { id: number; name: string; am: string | null; pm: string | null }[] }[];
};
const STATUS: Record<string, string> = { pending: "Waiting for the transport office", accepted: "Accepted", declined: "Declined" };

export function BusRequest({ studentId, options }: { studentId: number; options: BusOptions }) {
  const router = useRouter();
  const [f, setF] = useState({ route: 0, pickup: 0, drop: 0 });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const routes = options.routes ?? [];
  const route = routes.find((r) => r.id === f.route);
  const q = options.request;
  const facts = q && <Facts facts={[["Status", STATUS[q.status] ?? q.status], ["Why", q.reason], ["Route", q.route], ["Boards at", q.pickup], ["Gets off at", q.drop]]} />;
  if (q?.status === "pending") return (
    <Card title="Bus request" className="max-w-[540px]">
      <div className="space-y-4">{facts}<AskButton label="Cancel the request" ask="Cancel the request?" confirm="Cancel it" act={() => cancelBusRequest(q.id)} /></div>
    </Card>
  );
  const stop = (label: string, id: string, key: "pickup" | "drop") => (
    <Fld label={label} htmlFor={id}>
      <Select id={id} required value={f[key] || ""} onChange={(e) => setF({ ...f, [key]: Number(e.target.value), ...(key === "pickup" && !f.drop ? { drop: Number(e.target.value) } : {}) })}>
        <option value="">Choose</option>{route?.stops.map((s) => <option key={s.id} value={s.id}>{s.name}{s.am ? `, ${s.am}` : ""}</option>)}
      </Select>
    </Fld>
  );
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,540px)_minmax(0,1fr)]">
      <Card title="Ask for the bus">
        {routes.length === 0 ? <p>No bus routes yet.</p> : (
          <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await askForBus(studentId, f.route, f.pickup, f.drop); setMsg(r.ok ? { ok: true, text: r.message ?? "Sent" } : { ok: false, text: r.error }); if (r.ok) router.refresh(); }); }}>
            <Fld label="Route" htmlFor="br-route">
              <Select id="br-route" required value={f.route || ""} onChange={(e) => setF({ route: Number(e.target.value), pickup: 0, drop: 0 })}>
                <option value="">Choose</option>{routes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </Select>
            </Fld>
            {route && <>
              {!!route.fee && <p>Bus fee for a year: ₹{Number(route.fee).toLocaleString("en-IN")}. It is added to your fees if accepted.</p>}
              <div className="grid grid-cols-2 gap-3">{stop("Boards at", "br-pick", "pickup")}{stop("Gets off at", "br-drop", "drop")}</div>
            </>}
            <StateButton type="submit" state={pending ? "working" : "ready"} ready="Send request" working="Sending" done="Sent" disabled={!f.route || !f.pickup || !f.drop} />
            {msg && <Note ok={msg.ok}>{msg.text}</Note>}
          </form>
        )}
      </Card>
      {q && <Card title="Last request">{facts}</Card>}
    </div>
  );
}
