"use client";
// Twin insight (owner, 4 Dec): the right end of the attendance Summary. Worked out here from the register's own
// numbers (no model call), shown as Twin, the CampusTwin AI. One insight at a time, most important first (see the list in the code below):
//   1. students who fall under the institution's minimum with one more absence
//   2. a student marked present today after several absent days in a row (welcome them back)
//   3. today against this section's usual
//   4. the weekday that runs lowest
// The text writes itself in word by word when it changes; arrows step through the rest.
import { useEffect, useMemo, useState } from "react";
import { Card, Face } from "@/ui/parts";
import { TwinOrb } from "@/ui/twin-orb";

type Row = { id: number; name: string; photo?: string | null; gender?: string | null };
type Insight = { key: string; text: string; label?: string; people?: Row[]; spark?: number[] };

const WEEKDAYS = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];
const first = (n: string) => n.split(" ")[0];
const pct = (n: number) => `${Math.round(n)}%`;
const ord = (n: number) => { const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };

export type TwinItem = Insight;

/** Works out the insights (most important first). The page shows the head in the card's title row and the body below. */
export function useTwinInsights({ roster, marks, summary, minimum, date, todayPct, daily, streak }: {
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

    const names = (rs: Row[], n = 2) => rs.length <= n ? rs.map((r) => r.name).join(" and ") : `${rs.slice(0, n).map((r) => r.name).join(", ")} and ${rs.length - n} more`;
    const withSum = roster.filter((r) => summary[r.id] && summary[r.id].total >= 5);

    // 1. one more absence takes them under the minimum
    const edge = withSum.filter((r) => { const s = summary[r.id]; return s.pct >= minimum && (s.present / (s.total + 1)) * 100 < minimum; });
    if (edge.length) out.push({
      key: "edge", people: edge.slice(0, 6),
      text: `${names(edge)} ${edge.length === 1 ? "is" : "are"} just above ${pct(minimum)}. One more absence takes ${edge.length === 1 ? "them" : "each of them"} below the minimum, so a word today could keep ${edge.length === 1 ? "them" : "them all"} on track.`,
    });

    // 2. absent again today, several days running
    const again = roster.filter((r) => (streak[r.id] ?? 0) >= 2 && marks[r.id] === "absent").sort((a, b) => (streak[b.id] ?? 0) - (streak[a.id] ?? 0));
    if (again.length) { const r = again[0]; out.push({
      key: "again", people: again.slice(0, 6),
      text: `${r.name} is absent for the ${ord((streak[r.id] ?? 0) + 1)} day in a row${again.length > 1 ? `, and ${again.length - 1} more also have a run going` : ""}. A call home today helps find out what is going on.`,
    }); }

    // 3. back after several days away
    const back = roster.filter((r) => (streak[r.id] ?? 0) >= 3 && marks[r.id] !== "absent" && marks[r.id] !== "leave").sort((a, b) => (streak[b.id] ?? 0) - (streak[a.id] ?? 0));
    if (back.length) { const r = back[0]; out.push({
      key: "back", people: back.slice(0, 6),
      text: `${r.name} is back after ${streak[r.id]} days away${back.length > 1 ? `, along with ${back.length - 1} more` : ""}. A quick welcome back and help with missed work makes it easier for ${first(r.name)} to settle in.`,
    }); }

    // 4. already below: how many present days in a row bring each one back
    const under = withSum.filter((r) => summary[r.id].pct < minimum).sort((a, b) => summary[a.id].pct - summary[b.id].pct);
    if (under.length) {
      const need = (r: Row) => { const s = summary[r.id]; return Math.max(1, Math.ceil((minimum * s.total - 100 * s.present) / (100 - minimum))); };
      const r = under[0];
      out.push({
        key: "under", people: under.slice(0, 6),
        text: under.length === 1
          ? `${r.name} is at ${pct(summary[r.id].pct)}, below the ${pct(minimum)} minimum. ${first(r.name)} needs ${need(r)} present ${need(r) === 1 ? "day" : "days"} in a row to get back above it.`
          : `${under.length} students are below the ${pct(minimum)} minimum. ${r.name} is lowest at ${pct(summary[r.id].pct)} and needs ${need(r)} present days in a row to recover.`,
      });
    }

    // 5. today against the usual (the recent days before this one)
    const before = daily.filter((d) => d.on_date < date && d.total > 0).slice(-30);
    if (todayPct != null && before.length >= 5) {
      const usual = (before.reduce((a, d) => a + d.present / d.total, 0) / before.length) * 100;
      const diff = Math.round(todayPct - usual);
      out.push({
        key: "usual", spark: [...before.slice(-14).map((d) => (d.present / d.total) * 100), todayPct],
        text: diff === 0 ? `Today is right on this class's usual ${pct(usual)}, the average of the last ${before.length} school days.`
          : diff > 0 ? `Today is ${diff} points above this class's usual ${pct(usual)}, the average of the last ${before.length} school days. A good day.`
          : `Today is ${-diff} points below this class's usual ${pct(usual)}, the average of the last ${before.length} school days. Worth checking if something is going on.`,
      });
    }

    // 6. this week against last week
    const days = daily.filter((d) => d.total > 0 && d.on_date <= date);
    if (days.length >= 10) {
      const avgOf = (xs: typeof days) => (xs.reduce((a, d) => a + d.present / d.total, 0) / xs.length) * 100;
      const now = avgOf(days.slice(-5)), prev = avgOf(days.slice(-10, -5)), diff = Math.round(now - prev);
      if (Math.abs(diff) >= 1) out.push({
        key: "week", spark: days.slice(-10).map((d) => (d.present / d.total) * 100),
        text: diff > 0 ? `Attendance is climbing: the last 5 school days averaged ${pct(now)}, up ${diff} points on the 5 before (${pct(prev)}).`
          : `Attendance is slipping: the last 5 school days averaged ${pct(now)}, down ${-diff} points on the 5 before (${pct(prev)}).`,
      });
    }

    // 7. the weekday that runs lowest
    if (daily.length >= 10) {
      const by = new Map<number, { s: number; n: number }>();
      let all = 0, n = 0;
      for (const d of daily) {
        if (!d.total) continue;
        const w = new Date(`${d.on_date}T00:00:00Z`).getUTCDay();
        const p = (d.present / d.total) * 100; all += p; n += 1;
        const v = by.get(w) ?? { s: 0, n: 0 }; v.s += p; v.n += 1; by.set(w, v);
      }
      const avg = all / Math.max(1, n);
      const low = [...by.entries()].filter(([, v]) => v.n >= 2).map(([w, v]) => ({ w, p: v.s / v.n })).sort((a, b) => a.p - b.p)[0];
      if (low && avg - low.p >= 1) out.push({ key: "weekday", text: `${WEEKDAYS[low.w]} run lowest for this class at ${pct(low.p)}, against ${pct(avg)} overall. Plan tests and key lessons away from ${WEEKDAYS[low.w]} where you can.` });
    }

    // 8. class average this week (Monday to this date) against the minimum, today counted live
    {
      const d0 = new Date(`${date}T00:00:00Z`); const mon = new Date(d0); mon.setUTCDate(d0.getUTCDate() - ((d0.getUTCDay() + 6) % 7));
      const monday = mon.toISOString().slice(0, 10);
      const wk = daily.filter((d) => d.total > 0 && d.on_date >= monday && d.on_date < date).map((d) => (d.present / d.total) * 100);
      if (todayPct != null) wk.push(todayPct);
      if (wk.length >= 2) {
        const avg = wk.reduce((a, v) => a + v, 0) / wk.length;
        out.push({ key: "avg", spark: wk, text: `This class averages ${pct(avg)} attendance this week over ${wk.length} school days, ${avg >= minimum ? `${Math.round(avg - minimum)} points above` : `${Math.round(minimum - avg)} points below`} the ${pct(minimum)} minimum set by the institution.` });
      }
    }

    // 9. perfect attendance
    const perfect = withSum.filter((r) => summary[r.id].present >= summary[r.id].total);
    if (perfect.length) out.push({
      key: "perfect", people: perfect.slice(0, 6),
      text: `${perfect.length === 1 ? `${perfect[0].name} has` : `${perfect.length} students have`} not missed a single day this year. A word of praise in class keeps it going.`,
    });
    return out;
  }, [roster, marks, summary, minimum, date, todayPct, daily, streak]);

  return list;
}

/** The title-row half: the Twin mark, "Twin insight" and the ‹ n/m › steps. */
export function TwinHead({ count, at, onStep }: { count: number; at: number; onStep: (i: number) => void }) {
  if (!count) return null;
  return (
    <div className="flex items-center gap-2">
      <TwinOrb size={24} />
      <span className="ct-twin-name">Twin insight</span>
      {count > 1 && (
        <span className="ml-auto flex items-center gap-1">
          <button type="button" className="ct-twin-step" aria-label="Previous insight" disabled={at === 0} onClick={() => onStep(at - 1)}>‹</button>
          <Dots count={count} at={at} onStep={onStep} />
          <button type="button" className="ct-twin-step" aria-label="Next insight" disabled={at === count - 1} onClick={() => onStep(at + 1)}>›</button>
        </span>
      )}
    </div>
  );
}

/** The body: the insight text (writes itself in word by word), the people, a trend line. */
export function TwinBody({ item }: { item?: Insight }) {
  if (!item) return null;
  return <TwinWrite key={item.key + item.text} item={item} />; // a new insight starts over: think, then write
}

// Twin "works" first (owner, 5 Dec: feel like the AI did the work): a shimmering "Thinking" line for a moment, then
// the answer streams in word by word with a caret, then the faces or trend line settle in. Reduced motion: shown at once.
function TwinWrite({ item }: { item: Insight }) {
  const [phase, setPhase] = useState<"think" | "write" | "done">("think");
  const words = item.text.split(" ");
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (phase !== "write") return;
    const id = setInterval(() => setShown((n) => { if (n + 1 >= words.length) { clearInterval(id); setPhase("done"); } return n + 1; }), 45);
    return () => clearInterval(id);
  }, [phase, words.length]);
  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // think only once per visit (owner, 5 Dec: thinking again and again feels fake); later insights just write
    let thought = false;
    try { thought = sessionStorage.getItem("ct-twin-thought") === "1"; } catch { /* storage off */ }
    const wait = still || thought ? 0 : 1100;
    // remembered only once the thinking has really been shown
    const a = setTimeout(() => { try { sessionStorage.setItem("ct-twin-thought", "1"); } catch { /* storage off */ } setPhase("write"); }, wait);
    const b = still ? setTimeout(() => setPhase("done"), 0) : undefined;
    return () => { clearTimeout(a); if (b) clearTimeout(b); };
  }, [item.text]);
  return (
    <aside className="ct-twin" aria-live="polite" aria-busy={phase === "think"} aria-label="Twin insight">
      {phase === "think" ? (
        <div className="ct-twin-think"><span className="ct-twin-shimmer">Thinking</span><span className="ct-twin-dots" aria-hidden><i /><i /><i /></span></div>
      ) : (
        <p className="ct-twin-text mt-0!">
          {/* the words appear one by one and the caret follows the last one (no jumping to the end) */}
          {(phase === "write" ? words.slice(0, shown) : words).map((w, k) => <span key={k} className="ct-twin-w">{w} </span>)}
          {phase === "write" && <span className="ct-twin-caret" aria-hidden />}
        </p>
      )}
      {phase === "done" && item.people && item.people.length > 0 && (
        <div className="ct-twin-after mt-3 flex items-center">
          {item.people.map((p, k) => (
            <span key={p.id} className="ct-twin-face" style={{ zIndex: 10 - k }} title={p.name}><Face name={p.name} photo={p.photo} gender={p.gender} official={false} size={28} /></span>
          ))}
        </div>
      )}
      {phase === "done" && item.spark && <div className="ct-twin-after"><Spark values={item.spark} /></div>}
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

/** A summary card with Twin: the head (mark, label, steps) in the card's title row, the insight beside the figures. */
export function TwinCard({ title, items, children }: { title: string; items: Insight[]; children: React.ReactNode }) {
  const [step, setStep] = useState(0);
  const at = Math.min(step, Math.max(0, items.length - 1));
  const on = items.length > 0;
  return (
    <Card title={title} tab className="w-full" right={on ? <div className="hidden w-[320px] lg:block"><TwinHead count={items.length} at={at} onStep={setStep} /></div> : undefined}>
      {/* the figures keep their room; when the card is narrow, Twin's text moves under them */}
      <div className="flex flex-wrap items-start gap-x-10 gap-y-5">
        <div className="min-w-[440px] flex-1 max-sm:min-w-0">{children}</div>
        {on && (
          <div className="min-w-[260px] flex-1 lg:w-[320px] lg:flex-none">
            <div className="mb-2 lg:hidden"><TwinHead count={items.length} at={at} onStep={setStep} /></div>
            <TwinBody item={items[at]} />
          </div>
        )}
      </div>
    </Card>
  );
}

/** Twin in its own premium card (owner, 5 Dec: "a section block, premium, like Meta's AI"): the mark and label on
 *  top with the steps, then the insight in larger type. */
export function TwinPanel({ items }: { items: Insight[] }) {
  if (!items.length) return null;
  // one well-written paragraph with the key facts in bold, like an assistant would say it (owner, 5 Dec)
  return (
    <section className="ct-twin-panel" aria-label="Twin insight">
      <div className="flex items-center gap-2.5">
        <TwinOrb size={30} />
        <span className="ct-twin-name text-[15px]">Twin insight</span>
      </div>
      <TwinPara text={items.slice(0, 3).map((x) => x.text).join(" ")} />
    </section>
  );
}

// Twin thinks once per visit, then the paragraph settles in; **…** marks a key fact in bold
function TwinPara({ text }: { text: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let thought = false;
    try { thought = sessionStorage.getItem("ct-twin-thought") === "1"; } catch { /* storage off */ }
    const t = setTimeout(() => { try { sessionStorage.setItem("ct-twin-thought", "1"); } catch { /* storage off */ } setReady(true); }, still || thought ? 0 : 1100);
    return () => clearTimeout(t);
  }, [text]);
  if (!ready) return <div className="ct-twin-think mt-3"><span className="ct-twin-shimmer">Thinking</span><span className="ct-twin-dots" aria-hidden><i /><i /><i /></span></div>;
  return (
    <p className="ct-twin-para" aria-live="polite">
      {text.split(/(\*\*[^*]+\*\*)/).map((part, k) => part.startsWith("**") ? <b key={k}>{part.slice(2, -2)}</b> : <span key={k}>{part}</span>)}
    </p>
  );
}

// which insight is showing: one dot each, the current one a longer orange pill; a dot jumps to its insight
function Dots({ count, at, onStep }: { count: number; at: number; onStep: (i: number) => void }) {
  return (
    <span className="ct-dots" role="tablist" aria-label="Insights">
      {Array.from({ length: count }, (_, i) => (
        <button key={i} type="button" role="tab" aria-selected={i === at} aria-label={`Insight ${i + 1} of ${count}`} onClick={() => onStep(i)} className={i === at ? "is-on" : ""} />
      ))}
    </span>
  );
}
