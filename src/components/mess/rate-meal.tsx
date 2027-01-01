"use client";
// A boarder rates a meal of today or yesterday, once, with one line if they want (1128).
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { rateMeal } from "@/app/dashboard/hostel/family-actions";
import { dayName, MEALS } from "@/components/mess/join";
import { Fld, Input, Note, Select } from "@/ui/parts";
import { StateButton } from "@/ui/kit";

export type RatedMeal = { day: string; meal: string; rating: number | null; note: string | null };
const WORDS = ["Bad", "Poor", "Fair", "Good", "Very good"];
const label = (m: RatedMeal) => `${MEALS.find(([k]) => k === m.meal)?.[1] ?? m.meal}, ${dayName(m.day)}`;

export function RateMeal({ studentId, meals }: { studentId: number; meals: RatedMeal[] }) {
  const router = useRouter();
  const open = meals.filter((m) => m.rating == null);
  const [f, setF] = useState({ at: "", rating: 0, note: "" });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const chosen = open.find((m) => `${m.day}|${m.meal}` === f.at) ?? open[0];
  return (
    <div className="space-y-5">
      {!chosen ? <p>Nothing to rate right now. You can rate a meal once it&apos;s served, today and tomorrow.</p> : (
        <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await rateMeal(studentId, chosen.day, chosen.meal, f.rating, f.note); setMsg(r.ok ? { ok: true, text: r.message ?? "Sent" } : { ok: false, text: r.error }); if (r.ok) { setF({ at: "", rating: 0, note: "" }); router.refresh(); } }); }}>
          <Fld label="Meal" htmlFor="rm-meal"><Select id="rm-meal" required value={`${chosen.day}|${chosen.meal}`} onChange={(e) => setF({ ...f, at: e.target.value })}>{open.map((m) => <option key={`${m.day}|${m.meal}`} value={`${m.day}|${m.meal}`}>{label(m)}</option>)}</Select></Fld>
          <Fld label="How was it" htmlFor="rm-rating"><Select id="rm-rating" required value={f.rating || ""} onChange={(e) => setF({ ...f, rating: Number(e.target.value) })}><option value="">Choose</option>{WORDS.map((w, i) => <option key={w} value={i + 1}>{w}</option>).reverse()}</Select></Fld>
          <Fld label="One line (the mess sees it without your name)" htmlFor="rm-note"><Input id="rm-note" maxLength={200} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Fld>
          <StateButton type="submit" state={pending ? "working" : "ready"} ready="Send" working="Sending" done="Sent" disabled={!f.rating} />
        </form>
      )}
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
    </div>
  );
}
