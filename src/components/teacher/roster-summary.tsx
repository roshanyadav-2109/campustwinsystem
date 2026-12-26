"use client";
import { Columns } from "@/ui/charts";
import { BlockTicks } from "@/ui/block-ticks";

// The class at a glance above the students list (owner, 26 Dec 2026): section blocks with column graphs, each with its own
// tick boxes. A tick in one block redraws the others for those students (tick Girls: attendance and missing details are the
// girls' own) and filters the list. Attendance follows its own ticks too: only Absent ticked draws the absent share.
export type Marks = Record<string, Record<number, string>>; // day -> student -> mark
export type Ticks = { gender: string[]; today: string[]; gap: string[] };
export type Pupil = { id: number; gender: string; gaps: string[] };
export const isPresent = (m?: string) => m === "present" || m === "late";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayWord = (iso: string) => `${Number(iso.slice(8, 10))} ${MON[Number(iso.slice(5, 7)) - 1]}`;
const weekday = (iso: string) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(`${iso}T00:00:00Z`).getUTCDay()];
const whole = (n: number) => (Number.isInteger(n) ? String(n) : ""); // no half students on the axis
const share = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);

const tests: Record<keyof Ticks, (p: Pupil, t: string[], today: Record<number, string>) => boolean> = {
  gender: (p, t) => t.includes(p.gender),
  // before today is marked there is nobody to filter by it; the graph still follows the tick
  today: (p, t, today) => !Object.keys(today).length || t.some((k) => (k === "present" ? isPresent(today[p.id]) : today[p.id] === k)),
  gap: (p, t) => t.some((k) => p.gaps.includes(k)),
};
/** The students the ticks leave; `except` skips a block's own ticks when drawing that block. */
export const pickPupils = (all: Pupil[], ticks: Ticks, today: Record<number, string>, except?: keyof Ticks) =>
  all.filter((p) => (Object.keys(tests) as (keyof Ticks)[]).every((k) => k === except || !ticks[k].length || tests[k](p, ticks[k], today)));

export function RosterSummary({ pupils, genders, gaps, marks, today, ticks, onTicks }: {
  pupils: Pupil[]; genders: { key: string; label: string }[]; gaps: { key: string; label: string }[];
  marks: Marks; today: Record<number, string>; ticks: Ticks; onTicks: (t: Ticks) => void;
}) {
  const set = (k: keyof Ticks) => (v: string[]) => onTicks({ ...ticks, [k]: v });
  const only = (t: string[], opts: { key: string; label: string }[]) => (t.length === 1 && opts.length > 1 ? t[0] : undefined);
  const forGender = pickPupils(pupils, ticks, today, "gender"), forDays = pickPupils(pupils, ticks, today, "today"), forGaps = pickPupils(pupils, ticks, today, "gap");
  const some = genders.filter((g) => pupils.some((p) => p.gender === g.key)), lacking = gaps.filter((g) => pupils.some((p) => p.gaps.includes(g.key)));
  const absent = ticks.today.length === 1 && ticks.today[0] === "absent", word = absent ? "Absent" : "Present";
  const count = (day: Record<number, string>) => {
    const m = forDays.map((p) => day[p.id]).filter(Boolean);
    return { n: m.filter((x) => (absent ? x === "absent" : isPresent(x))).length, of: m.length };
  };
  const now = count(today);
  return (
    <div className="ct-rs">
      <section>
        <h2>Students</h2>
        <div className="ct-rs-top"><p className="ct-rs-big">{(ticks.gender.length ? forGender.filter((p) => ticks.gender.includes(p.gender)) : forGender).length}</p>{some.length > 1 && <BlockTicks label="Gender" options={some} value={ticks.gender} onChange={set("gender")} />}</div>
        <Columns label="Students by gender" values height={150} format={whole} empty="No students here" highlight={only(ticks.gender, some)}
          items={some.map((g) => ({ key: g.key, label: g.label, value: forGender.filter((p) => p.gender === g.key).length }))} />
      </section>
      <section>
        <h2>{word} today</h2>
        <div className="ct-rs-top"><p className="ct-rs-big" data-word={now.of ? undefined : ""}>{now.of ? `${share(now.n, now.of)}%` : "Not marked"}</p><BlockTicks label="Attendance" options={[{ key: "present", label: "Present" }, { key: "absent", label: "Absent" }]} value={ticks.today} onChange={set("today")} /></div>
        <Columns label={`${word} each day`} values height={150} format={(n) => `${Math.round(n)}%`} empty={absent ? "Nobody absent" : "No attendance yet"}
          items={Object.keys(marks).sort().map((d) => { const c = count(marks[d]); return { key: d, label: weekday(d), value: share(c.n, c.of), tip: `${weekday(d)} ${dayWord(d)}: ${c.n} /${c.of} ${word.toLowerCase()}` }; })} />
      </section>
      {gaps.length > 0 && (
        <section>
          <h2>Details missing</h2>
          <div className="ct-rs-top"><p className="ct-rs-big">{forGaps.filter((p) => (ticks.gap.length ? ticks.gap.some((k) => p.gaps.includes(k)) : p.gaps.length)).length}</p>{lacking.length > 1 && <BlockTicks label="Missing detail" options={lacking} value={ticks.gap} onChange={set("gap")} />}</div>
          <Columns label="Students with a detail missing" values height={150} format={whole} empty="Nothing missing" highlight={only(ticks.gap, lacking)}
            items={gaps.map((g) => ({ key: g.key, label: g.label, value: forGaps.filter((p) => p.gaps.includes(g.key)).length }))} />
        </section>
      )}
    </div>
  );
}
