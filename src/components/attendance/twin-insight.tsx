"use client";
// Twin insight (owner, 4 Dec): the right end of the attendance Summary. Worked out here from the register's own
// numbers (no model call), shown as Twin, the CampusTwin AI. One insight at a time, most important first:
//   1. students who fall under the institution's minimum with one more absence
//   2. a student marked present today after several absent days in a row (welcome them back)
//   3. today against this section's usual
//   4. the weekday that runs lowest
// The text writes itself in word by word when it changes; arrows step through the rest.
import { useMemo, useState } from "react";
import { Face } from "@/ui/parts";
import { TwinOrb } from "@/ui/twin-orb";

type Row = { id: number; name: string; photo?: string | null };
type Insight = { key: string; text: string; people?: Row[]; spark?: number[] };

const WEEKDAYS = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];
const first = (n: string) => n.split(" ")[0];
const pct = (n: number) => `${Math.round(n)}%`;

export function TwinInsight({ roster, marks, summary, minimum, date, todayPct, daily, streak }: {
  roster: Row[];
  marks: Record<number, string | undefined>;          // what the register shows now (present / absent / leave …)
  summary: Record<number, { pct: number; present: number; total: number }>;
  minimum: number;
  date: string;
  todayPct: number | null;                             // live present % for this date, null when nothing to count
  daily: { on_date: string; present: number; total: number }[];
  streak: Record<number, number>;
}) {
  const list = useMemo<Insight[]>(() => {
    const out: Insight[] = [];

    // 1. one more absence takes them under the minimum
    const edge = roster.filter((r) => {
      const s = summary[r.id];
      if (!s || s.total < 5 || s.pct < minimum) return false;
      return (s.present / (s.total + 1)) * 100 < minimum;
    });
    if (edge.length) {
      out.push({
        key: "edge", people: edge.slice(0, 5),
        text: edge.length === 1
          ? `${edge[0].name} drops below ${pct(minimum)} with one more absence. Worth a word today.`
          : `${edge.length} students drop below ${pct(minimum)} with one more absence. Worth a word today.`,
      });
    }

    // 2. back after several days away
    const back = roster.filter((r) => (streak[r.id] ?? 0) >= 3 && marks[r.id] !== "absent" && marks[r.id] !== "leave")
      .sort((a, b) => (streak[b.id] ?? 0) - (streak[a.id] ?? 0));
    if (back.length) {
      const r = back[0];
      out.push({
        key: "back", people: back.slice(0, 5),
        text: back.length === 1
          ? `${r.name} is back after ${streak[r.id]} days away. A quick welcome back helps ${first(r.name)} settle in.`
          : `${back.length} students are back after 3 or more days away, ${r.name} after ${streak[r.id]}. A quick welcome back helps.`,
      });
    }

    // 3. today against the usual (the recent days before this one)
    const before = daily.filter((d) => d.on_date < date && d.total > 0).slice(-30);
    if (todayPct != null && before.length >= 5) {
      const usual = (before.reduce((a, d) => a + d.present / d.total, 0) / before.length) * 100;
      const diff = Math.round(todayPct - usual);
      out.push({
        key: "usual", spark: [...before.slice(-14).map((d) => (d.present / d.total) * 100), todayPct],
        text: diff === 0 ? `Today is right on this class's usual ${pct(usual)}.`
          : diff > 0 ? `Today is ${diff} points above this class's usual ${pct(usual)}.`
          : `Today is ${-diff} points below this class's usual ${pct(usual)}. Check if something is going on.`,
      });
    }

    // 4. the weekday that runs lowest (needs a few weeks of days)
    if (daily.length >= 15) {
      const by = new Map<number, { s: number; n: number }>();
      let all = 0;
      for (const d of daily) {
        if (!d.total) continue;
        const w = new Date(`${d.on_date}T00:00:00Z`).getUTCDay();
        const p = (d.present / d.total) * 100; all += p;
        const v = by.get(w) ?? { s: 0, n: 0 }; v.s += p; v.n += 1; by.set(w, v);
      }
      const avg = all / daily.length;
      const low = [...by.entries()].filter(([, v]) => v.n >= 2).map(([w, v]) => ({ w, p: v.s / v.n })).sort((a, b) => a.p - b.p)[0];
      if (low && avg - low.p >= 2) out.push({ key: "weekday", text: `${WEEKDAYS[low.w]} run lowest for this class at ${pct(low.p)}, against ${pct(avg)} on other days.` });
    }
    return out;
  }, [roster, marks, summary, minimum, date, todayPct, daily, streak]);

  const [at, setAt] = useState(0);
  if (!list.length) return null;
  const i = Math.min(at, list.length - 1);
  const cur = list[i];

  return (
    <aside className="ct-twin" aria-live="polite" aria-label="Twin insight">
      <div className="flex items-center gap-2">
        <TwinOrb size={24} />
        <span className="ct-twin-name">Twin insight</span>
        {list.length > 1 && (
          <span className="ml-auto flex items-center gap-1">
            <button type="button" className="ct-twin-step" aria-label="Previous insight" disabled={i === 0} onClick={() => setAt(i - 1)}>‹</button>
            <span className="text-[12px] tabular-nums text-[var(--ct-muted)]">{i + 1}/{list.length}</span>
            <button type="button" className="ct-twin-step" aria-label="Next insight" disabled={i === list.length - 1} onClick={() => setAt(i + 1)}>›</button>
          </span>
        )}
      </div>
      {/* the text writes itself in, word by word, each time the insight changes */}
      <p key={cur.key + cur.text} className="ct-twin-text">
        {cur.text.split(" ").map((w, k) => <span key={k} style={{ animationDelay: `${k * 35}ms` }}>{w} </span>)}
      </p>
      {cur.people && cur.people.length > 0 && (
        <div className="mt-3 flex items-center">
          {cur.people.map((p, k) => (
            <span key={p.id} className="ct-twin-face" style={{ zIndex: 10 - k }} title={p.name}><Face name={p.name} photo={p.photo} size={28} /></span>
          ))}
        </div>
      )}
      {cur.spark && <Spark values={cur.spark} />}
    </aside>
  );
}

// a tiny trend line: the recent days, today as the last dot
function Spark({ values }: { values: number[] }) {
  const w = 220, h = 36, lo = Math.min(...values) - 2, hi = Math.max(...values) + 2;
  const x = (k: number) => (k / Math.max(1, values.length - 1)) * (w - 6) + 3;
  const y = (v: number) => h - 3 - ((v - lo) / Math.max(1, hi - lo)) * (h - 6);
  const d = values.map((v, k) => `${k ? "L" : "M"}${x(k).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  const last = values.length - 1;
  return (
    <svg className="mt-3 block" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
      <path d={d} fill="none" stroke="#f2661c" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(last)} cy={y(values[last])} r="4" fill="#f2661c" stroke="#fff" strokeWidth="2" />
    </svg>
  );
}
