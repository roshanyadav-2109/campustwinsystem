"use client";
// Not on a mess plan: asking to join on the page, beside the request already made, and the campus's messes with their rates.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { askToJoinMess, cancelJoinMess } from "@/app/dashboard/hostel/family-actions";
import { AskButton } from "@/components/student/ask-button";
import { Facts, None, Records } from "@/components/student/record-list";
import { Card, Fld, Input, Note, Select, Textarea } from "@/ui/parts";
import { Choices, StateButton } from "@/ui/kit";

export type MessOptions = {
  messes: { id: number; name: string; hostel: string | null; billing: string; monthly: number; rates: number[]; meals: number; requests: boolean }[];
  request: { id: number; mess: string; from: string; meals: number; status: string; note: string | null; at: string } | null;
};
export const MEALS = [["breakfast", "Breakfast", 1], ["lunch", "Lunch", 2], ["snacks", "Snacks", 4], ["dinner", "Dinner", 8]] as const;
export const mealNames = (mask: number) => MEALS.filter(([, , b]) => (mask & b) > 0).map(([, l]) => l).join(", ");
export const dayName = (s: string) => new Date(`${s}T00:00:00+05:30`).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short" });
export const addDays = (s: string, n: number) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const MealPick = ({ value, onChange }: { value: number; onChange: (mask: number) => void }) => (
  <Fld label="Meals"><Choices label="Meals" many options={MEALS.map(([, l, b]) => ({ value: String(b), label: l }))} value={MEALS.filter(([, , b]) => (value & b) > 0).map(([, , b]) => String(b))} onChange={(v) => onChange(v.reduce((n, x) => n | Number(x), 0))} /></Fld>
);
const REQUEST: Record<string, string> = { requested: "Waiting for the mess", approved: "Approved", declined: "Declined", cancelled: "Cancelled" };

export function MessJoin({ studentId, today, options }: { studentId: number; today: string; options: MessOptions }) {
  const router = useRouter();
  const open = options.messes.filter((m) => m.requests), req = options.request;
  const [f, setF] = useState({ mess: open[0]?.id ?? 0, from: addDays(today, 1), meals: 15, note: "" });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const may = open.length > 0 && req?.status !== "requested";
  const rate = (m: MessOptions["messes"][number]) => (m.billing === "flat" ? `₹${Number(m.monthly).toLocaleString("en-IN")} a month` : MEALS.map(([, l, b], i) => ((m.meals & b) > 0 ? `${l} ₹${Number(m.rates[i] ?? 0)}` : "")).filter(Boolean).join(", "));
  return (
    <div>
      {(may || req) && (
        <div className={`mb-9 grid items-start gap-4 ${may ? "lg:grid-cols-[minmax(0,540px)_minmax(0,1fr)]" : "max-w-[540px]"}`}>
          {may && (
            <Card title="Ask to join a mess">
              <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await askToJoinMess(studentId, f.mess, f.from, f.meals, f.note); setMsg(r.ok ? { ok: true, text: r.message ?? "Sent" } : { ok: false, text: r.error }); if (r.ok) router.refresh(); }); }}>
                <div className="grid grid-cols-2 gap-3">
                  <Fld label="Mess" htmlFor="mj-mess"><Select id="mj-mess" required value={f.mess} onChange={(e) => setF({ ...f, mess: Number(e.target.value) })}>{open.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></Fld>
                  <Fld label="From" htmlFor="mj-from"><Input id="mj-from" required type="date" min={today} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Fld>
                </div>
                <MealPick value={f.meals} onChange={(meals) => setF({ ...f, meals })} />
                <Fld label="Note for the mess" htmlFor="mj-note"><Textarea id="mj-note" rows={2} maxLength={300} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Fld>
                <StateButton type="submit" state={pending ? "working" : "ready"} ready="Ask to join" working="Sending" done="Sent" disabled={!f.mess || f.meals < 1 || !f.from} />
                {msg && <Note ok={msg.ok}>{msg.text}</Note>}
              </form>
            </Card>
          )}
          {req && (
            <Card title="My request">
              <Facts facts={[["Status", REQUEST[req.status] ?? req.status], ["Mess", req.mess], ["From", dayName(req.from)], ["Meals", mealNames(req.meals)], ["Note", req.note]]} />
              {req.status === "requested" && <div className="mt-5"><AskButton label="Cancel this request" className="bg-white!" ask="Cancel this request?" confirm="Cancel the request" act={() => cancelJoinMess(req.id)} /></div>}
            </Card>
          )}
        </div>
      )}
      {!options.messes.length ? <None>Not on a mess plan now. To join a mess, ask the hostel or mess office.</None> : (
        <Records label="Messes" title="Messes" columns={[{ label: "Mess", width: "24%" }, { label: "Hostel", width: "20%" }, { label: "Price" }, { label: "Joining", width: "18%" }]}
          rows={options.messes.map((m) => { const how = m.requests ? "Ask here" : "Ask the office"; return { id: m.id, name: m.name, cells: [m.name, m.hostel ?? "", rate(m), how], body: <Facts facts={[["Hostel", m.hostel], ["Price", rate(m)], ["Meals", mealNames(m.meals)], ["Joining", how]]} /> }; })} />
      )}
    </div>
  );
}
