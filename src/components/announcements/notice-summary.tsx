"use client";
import Link from "@/components/ui/hover-link";
import { Columns } from "@/ui/charts";
import { BlockTicks } from "@/ui/block-ticks";

// Above a student's or parent's announcements (owner, 27 Dec 2026): section blocks, each with its figure and a picture of it.
// Ticks in one block redraw the other and the list. The next deadline is a small calendar with the day itself in red.
export type NoticeMark = { month: string; read: "new" | "read"; kinds: string[] };
export type NoticeTicks = { read: string[]; kind: string[] };
export type DueDay = { title: string; due: string; link: string; days: number };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const KINDS = [{ key: "urgent", label: "Urgent" }, { key: "important", label: "Important" }, { key: "poll", label: "Poll" }, { key: "other", label: "Other" }];
const READ = [{ key: "new", label: "New" }, { key: "read", label: "Read" }];
const whole = (n: number) => (Number.isInteger(n) ? String(n) : "");
export const fitsTicks = (m: NoticeMark, t: NoticeTicks) => (!t.read.length || t.read.includes(m.read)) && (!t.kind.length || m.kinds.some((k) => t.kind.includes(k)));

/** The six months up to the latest notice, so a quiet month shows as a gap. */
function months(marks: NoticeMark[]) {
  const last = marks.map((m) => m.month).sort().at(-1);
  if (!last) return [];
  const end = Number(last.slice(0, 4)) * 12 + Number(last.slice(5, 7)) - 1;
  return Array.from({ length: 6 }, (_, i) => { const n = end - 5 + i; return { key: `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`, label: MON[n % 12] }; });
}

export function NoticeSummary({ marks, ticks, onTicks, deadlines, today }: { marks: NoticeMark[]; ticks: NoticeTicks; onTicks: (t: NoticeTicks) => void; deadlines: DueDay[]; today: string }) {
  const ofKind = marks.filter((m) => fitsTicks(m, { read: [], kind: ticks.kind })), ofRead = marks.filter((m) => fitsTicks(m, { read: ticks.read, kind: [] }));
  const both = marks.filter((m) => fitsTicks(m, ticks)), kinds = KINDS.filter((k) => marks.some((m) => m.kinds.includes(k.key)));
  const lone = ticks.kind.length === 1 ? KINDS.find((k) => k.key === ticks.kind[0]) : undefined, first = lone ?? kinds[0];
  const reads = READ.filter((r) => marks.some((m) => m.read === r.key)), onlyRead = ticks.read.length === 1 && ticks.read[0] === "read";
  return (
    // a phone goes straight to the list: bold and a dot already say what is new (owner, 1 Jan 2027)
    <div className={deadlines[0] ? "ct-rs" : "ct-rs max-lg:hidden!"}>
      {marks.length > 0 && (
        <section className="max-lg:hidden!">
          <h2>{onlyRead ? "Read" : "New"}</h2>
          <p className="ct-rs-big">{ofKind.filter((m) => m.read === (onlyRead ? "read" : "new")).length}</p>
          <Columns label="Announcements each month" values height={130} format={whole} empty="None match" items={months(marks).map((x) => ({ ...x, value: both.filter((m) => m.month === x.key).length }))} />
          {reads.length > 1 && <BlockTicks label="New or read" options={reads} value={ticks.read} onChange={(read) => onTicks({ ...ticks, read })} />}
        </section>
      )}
      {first && (
        <section className="max-lg:hidden!">
          <h2>{first.label}</h2>
          <p className="ct-rs-big">{ofRead.filter((m) => m.kinds.includes(first.key)).length}</p>
          <Columns label="Announcements by kind" values height={130} format={whole} empty="None match" highlight={lone?.key} items={kinds.map((k) => ({ ...k, value: ofRead.filter((m) => m.kinds.includes(k.key)).length }))} />
          {kinds.length > 1 && <BlockTicks label="Kind" options={kinds.filter((k) => k.key !== "other")} value={ticks.kind} onChange={(kind) => onTicks({ ...ticks, kind })} />}
        </section>
      )}
      {deadlines[0] && <NextDeadline list={deadlines} today={today} />}
    </div>
  );
}

const DAY = 86400000;
const at = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const isoOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const monday = (ms: number) => ms - ((new Date(ms).getUTCDay() + 6) % 7) * DAY;

function NextDeadline({ list, today }: { list: DueDay[]; today: string }) {
  const next = list[0];
  // four weeks from this one; a deadline further off is shown with the week before it
  const start = next.days <= 14 ? monday(at(today)) : monday(at(next.due)) - 7 * DAY;
  const cells = Array.from({ length: 28 }, (_, i) => isoOf(start + i * DAY));
  return (
    <section>
      <h2>Next deadline</h2>
      <p className="ct-rs-big">{next.days <= 0 ? "Today" : next.days === 1 ? "Tomorrow" : `${next.days} days`}</p>
      <Link href={next.link} className="ct-due-name">{next.title}</Link>
      <div className="ct-due" role="img" aria-label={`Due ${Number(next.due.slice(8))} ${MON[Number(next.due.slice(5, 7)) - 1]}`}>
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <i key={d}>{d}</i>)}
        {cells.map((d) => {
          const due = list.filter((x) => x.due.slice(0, 10) === d), n = Number(d.slice(8));
          return <span key={d} data-due={due.length ? "" : undefined} data-today={d === today ? "" : undefined} data-past={d < today ? "" : undefined} title={due.map((x) => x.title).join(", ") || undefined}>{n}</span>;
        })}
      </div>
    </section>
  );
}
