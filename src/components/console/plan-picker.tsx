"use client";
import { useState } from "react";
import { setPlan } from "@/app/console/actions";
import { PLAN_MODULES } from "./plan-form";
import { btnGhost, inputCls, labelCls } from "./ui";

export type PlanChoice = { code: string; name: string; active: boolean; features: { modules?: Record<string, boolean> } | null };

const CORE = ["Students and staff", "Timetable", "Attendance", "Exams and marks", "Announcements", "Reports"];
function Line({ on, text }: { on: boolean; text: string }) {
  return (
    <li className={`flex items-center gap-2 text-[13px] ${on ? "text-cx-text" : "text-cx-muted"}`}>
      <svg viewBox="0 0 16 16" className={`h-4 w-4 shrink-0 ${on ? "text-cx-ok" : "text-cx-bad"}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {on ? <path d="M3 8.5l3.2 3.2L13 5" /> : <path d="M4 4l8 8M12 4l-8 8" />}
      </svg>
      {text}{!on && <span className="sr-only"> (not in this plan)</span>}
    </li>
  );
}

// Choosing a plan shows what is in it (owner, 28 Dec 2026: a name alone tells nobody anything).
export function PlanPicker({ kind, id, plans, current }: { kind: "school" | "university"; id: number; plans: PlanChoice[]; current: string }) {
  const [code, setCode] = useState(current);
  const has = plans.find((p) => p.code === code)?.features?.modules ?? {};
  return (
    <form action={setPlan} className="space-y-4">
      <input type="hidden" name="id" value={id} /><input type="hidden" name="kind" value={kind} />
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[200px] flex-1">
          <label className={labelCls} htmlFor="p-plan">Plan</label>
          <select required id="p-plan" name="plan" value={code} onChange={(e) => setCode(e.target.value)} className={inputCls}>
            {plans.filter((p) => p.active || p.code === current).map((p) => <option key={p.code} value={p.code}>{p.name}{p.code === current ? " (now)" : ""}</option>)}
          </select>
        </div>
        <button className={btnGhost} disabled={code === current}>Change plan</button>
      </div>
      <ul aria-label="What is in this plan" className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
        {CORE.map((t) => <Line key={t} on text={t} />)}
        {PLAN_MODULES.map((m) => <Line key={m.key} on={!!has[m.key]} text={m.label} />)}
      </ul>
    </form>
  );
}
