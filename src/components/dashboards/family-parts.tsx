// Cards shared by the student home and the parent home (server and client safe: no hooks, no server reads).
// Owner rules: one hue per section, big areas light and small marks full colour, nothing beside titles,
// numbers readable without hover, no lines between rows.
import Link from "@/components/ui/hover-link";
import { Card, Metric, Chip, Columns, Clear, RowBlock, Btn, CAT, inr, shade } from "@/ui/parts";
import { TwinCard, type TwinItem } from "@/components/attendance/twin-insight";
import { ReceiptButton } from "@/components/fees/fees-downloads";
import type { ReceiptData } from "@/components/fees/shared";
import type { DayMark, DayStatus, EventItem, SubjectMark } from "@/components/dashboards/family-data";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const shortDay = (iso: string) => { const [, m, d] = iso.slice(0, 10).split("-").map(Number); return `${d} ${MON[m - 1]}`; };
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) / 86400000);

// ---------------------------------------------------------------- summary
export type FeeFacts = { due: number; next: string | null; href: string; online: boolean; receipt?: ReceiptData | null };
export type ResultFacts = { avg: number | null; band: string | null; exam: string | null; href: string };


/** One row of figures: attendance gauge, fees due (with Pay), homework due, last result band. */
export function FamilySummary({ today, attPct, attPresent, attTotal, attHref, fee, homeworkDue, homeworkHref, result, insights, minimum = 75, detailHref }: {
  today: string; attPct: number | null; attPresent: number; attTotal: number; attHref: string;
  fee: FeeFacts | null; homeworkDue: number; homeworkHref: string; result: ResultFacts;
  insights?: TwinItem[]; // Twin insight beside the figures, head in the title row
  minimum?: number;       // the institution's attendance minimum (tick on the attendance bar)
  detailHref?: string;    // "View details" at the foot
}) {
  const late = !!(fee && fee.due > 0 && fee.next && fee.next < today);
  return (
    <Wrap insights={insights} detailHref={detailHref}>
      <div className="ct-metrics is-even gap-y-6">
        {/* green at or above the institution's minimum, red below it (owner, 5 Dec) */}
        <div className={attPct == null ? "" : attPct < minimum ? "ct-att-low" : "ct-att-ok"}>
          <Metric label="Attendance" href={attHref} kind="neutral" value={attPct != null ? `${Math.round(attPct)}%` : "None yet"}
            mark={attPct != null ? <Gauge pct={attPct} mark={minimum} tone={attPct < minimum ? "#d93025" : "#1f9d55"} label={`${attPresent} of ${attTotal} days, minimum ${minimum}%`} /> : undefined} />
        </div>
        {fee && (
          <div className="min-w-0">
            <div className="ct-mlabel">Fees due</div>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
              <Link prefetch={false} href={fee.href} className={`ct-fig ${fee.due > 0 && late ? "v-bad" : ""}`} style={{ fontSize: 24 }}>{inr(fee.due)}</Link>
              {fee.due > 0 && fee.online && <Btn kind="primary" size={28} href={fee.href}>Pay</Btn>}
            </div>
            {fee.due > 0 && (
              <div className="mt-1.5 flex items-center gap-2">
                {late ? <Chip tone="bad">Late since {shortDay(fee.next!)}</Chip> : fee.next ? <span className="ct-meta">By {shortDay(fee.next)}</span> : null}
              </div>
            )}
            {fee.receipt && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="ct-meta">Paid {inr(fee.receipt.amount)} on {shortDay(fee.receipt.paidOn)}</span>
                <ReceiptButton receipt={fee.receipt} />
              </div>
            )}
          </div>
        )}
        <Metric label="Homework due" value={homeworkDue ? String(homeworkDue) : null} href={homeworkHref} kind="neutral" />
        <Metric label="Last result" href={result.href} kind="neutral" value={result.avg != null ? `${result.avg}%` : "None yet"}
          mark={result.avg != null ? <Gauge pct={result.avg} label={`${result.avg}% average${result.band ? `, grade ${result.band}` : ""}${result.exam ? ` in ${result.exam}` : ""}`} /> : undefined} />
      </div>
    </Wrap>
  );
}
function Wrap({ insights, detailHref, children }: { insights?: TwinItem[]; detailHref?: string; children: React.ReactNode }) {
  const body = <>{children}{detailHref && <Link prefetch={false} href={detailHref} className="ct-detail-link">View details<span aria-hidden> ›</span></Link>}</>;
  return insights ? <TwinCard title="Summary" items={insights}>{body}</TwinCard> : <Card title="Summary" tab className="w-full">{body}</Card>;
}

// A small semicircle gauge beside a figure (owner, 5 Dec, as Semrush's "AI Visibility"): light track, the value in
// slate-indigo, a dark tick at the minimum when there is one. Replaces the line of text under the figure.
function Gauge({ pct, mark, label, tone = "#5c5cc3" }: { pct: number; mark?: number; label: string; tone?: string }) {
  const p = Math.max(0, Math.min(100, pct)), r = 14, c = Math.PI * r;
  const at = (v: number, rr: number) => { const a = Math.PI * (1 - v / 100); return [18 + rr * Math.cos(a), 18 - rr * Math.sin(a)]; };
  const [t1x, t1y] = mark != null ? at(mark, r - 4.5) : [0, 0], [t2x, t2y] = mark != null ? at(mark, r + 4.5) : [0, 0];
  return (
    <svg className="ct-gauge" width="36" height="21" viewBox="0 0 36 21" role="img" aria-label={label}>
      <title>{label}</title>
      <path d="M4 18 A14 14 0 0 1 32 18" fill="none" stroke="#e4e4f6" strokeWidth="5" strokeLinecap="round" />
      <path d="M4 18 A14 14 0 0 1 32 18" fill="none" stroke={tone} strokeWidth="5" strokeLinecap="round" strokeDasharray={`${(p / 100) * c} ${c}`} />
      {mark != null && <line x1={t1x} y1={t1y} x2={t2x} y2={t2y} stroke="#1f1f1f" strokeWidth="1.6" strokeLinecap="round" />}
    </svg>
  );
}

// ---------------------------------------------------------------- last 30 days
const HUE = CAT[2]; // attendance: mint (owner: no purple overload)
const DAY_STYLE: Record<DayStatus, { bg: string; fg: string; label: string }> = {
  present: { bg: "var(--ct-present)", fg: "#fff", label: "Present" },
  late: { bg: "color-mix(in srgb, var(--ct-present) 55%, white)", fg: "#fff", label: "Late" },
  leave: { bg: shade(HUE, 3), fg: "var(--ct-text)", label: "Leave" },
  absent: { bg: "var(--ct-absent)", fg: "#fff", label: "Absent" },
  holiday: { bg: "#eef0f1", fg: "var(--ct-muted)", label: "Holiday" },
};
// legend chips untick to fade that kind of day (CSS only); literal classes so Tailwind keeps them
const FADE: Record<DayStatus, string> = {
  present: "[&:has(input[data-s=present]:not(:checked))_[data-d=present]]:opacity-15",
  late: "[&:has(input[data-s=late]:not(:checked))_[data-d=late]]:opacity-15",
  leave: "[&:has(input[data-s=leave]:not(:checked))_[data-d=leave]]:opacity-15",
  absent: "[&:has(input[data-s=absent]:not(:checked))_[data-d=absent]]:opacity-15",
  holiday: "[&:has(input[data-s=holiday]:not(:checked))_[data-d=holiday]]:opacity-15",
};
const ORDER: DayStatus[] = ["present", "late", "leave", "absent", "holiday"];

/** The last 30 marked days as squares with the date in them: present dark, absent burnt orange, holiday pale. */
export function DaysCard({ days, href }: { days: DayMark[]; href: string }) {
  const counted = days.filter((d) => d.status !== "holiday");
  const present = counted.filter((d) => d.status === "present" || d.status === "late").length;
  const absent = counted.filter((d) => d.status === "absent").length;
  const kinds = ORDER.filter((k) => k === "present" || k === "absent" || k === "holiday" || days.some((d) => d.status === k));
  const aria = `Last ${days.length} days: ${ORDER.map((k) => `${DAY_STYLE[k].label} ${days.filter((d) => d.status === k).length}`).join(", ")}`;
  return (
    <Card title="Last 30 days" href={href} className="w-full">
      {days.length === 0 ? <div className="ct-meta">Not marked yet</div> : (
        <div className={`flex flex-col gap-5 lg:flex-row lg:items-start lg:gap-8 ${kinds.map((k) => FADE[k]).join(" ")}`}>
          <div className="min-w-0 flex-1">
            <div role="img" aria-label={aria} className="grid w-full grid-cols-10 gap-1.5 sm:grid-cols-15">
              {days.map((d) => {
                const s = DAY_STYLE[d.status] ?? DAY_STYLE.holiday;
                return (
                  <span key={d.date} data-d={d.status} title={`${shortDay(d.date)} ${s.label}`}
                    className="flex aspect-square items-center justify-center rounded-[6px] text-[13px] font-semibold tabular-nums transition-opacity"
                    style={{ background: s.bg, color: s.fg }}>{Number(d.date.slice(8, 10))}</span>
                );
              })}
            </div>
            <div className="ct-togs" role="group" aria-label="Show or hide days">
              {kinds.map((k) => (
                <label key={k} className="ct-tog" style={{ ["--c" as string]: DAY_STYLE[k].bg === "#eef0f1" ? "#c9cdcc" : DAY_STYLE[k].bg } as React.CSSProperties}>
                  <input type="checkbox" defaultChecked data-s={k} aria-label={`Show ${DAY_STYLE[k].label}`} />
                  <span className="ct-tog-box" aria-hidden />{DAY_STYLE[k].label}
                </label>
              ))}
            </div>
          </div>
          <div className="ct-metrics shrink-0">
            <div className="min-w-0"><div className="ct-mlabel">Present</div><div className="mt-2"><span className="ct-fig" style={{ fontSize: 24, color: "var(--ct-present)" }}>{present}/{counted.length}</span></div></div>
            <div className="min-w-0"><div className="ct-mlabel">Absent</div><div className="mt-2"><span className="ct-fig" style={{ fontSize: 24, color: absent ? "var(--ct-absent)" : undefined }}>{absent}</span></div></div>
          </div>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- events
export function DateTile({ iso, hue }: { iso: string; hue: string }) {
  const [, m, d] = iso.slice(0, 10).split("-").map(Number);
  return (
    <span className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-[8px] leading-none" style={{ background: "var(--ct-paper)" }}>
      <span className="text-[12px] font-semibold" style={{ color: hue }}>{MON[m - 1]}</span>
      <span className="ct-fig mt-0.5 text-[16px]">{d}</span>
    </span>
  );
}
export function EventsCard({ events }: { events: EventItem[] }) {
  return (
    <Card title="Events" href="/dashboard/calendar" className="w-full">
      {events.length === 0 ? <div className="ct-meta">No events coming up</div> : (
        <ul className="-my-1 flex flex-col gap-1">
          {events.map((e) => (
            <li key={e.id}>
              <Link prefetch={false} href="/dashboard/calendar" className="ct-row-link -mx-2 flex items-center gap-3 px-2 py-1.5">
                <DateTile iso={e.date} hue="var(--ct-crimson)" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium text-[var(--ct-text)]">{e.title}</span>
                  {e.type && <span className="ct-meta block capitalize">{e.type}</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- homework
export type HomeworkItem = { id: number; title: string; subject: string; due: string; done: boolean };

const Tick = () => (
  <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" aria-hidden><path d="M4.5 10.5L8.25 14.25L15.5 6.5" /></svg>
);

export function HomeworkCard({ items, today, href }: { items: HomeworkItem[]; today: string; href: string }) {
  return (
    <Card title="Homework" href={href} className="w-full">
      {items.length === 0 ? <Clear title="Nothing due" /> : (
        <div>
          {items.slice(0, 6).map((hw) => {
            const n = daysBetween(today, hw.due);
            return (
              <RowBlock key={hw.id} name={hw.title} face={false} href={href}
                chips={<Chip>{hw.subject}</Chip>}
                aside={hw.done
                  ? <span className="inline-flex items-center gap-1 text-[14px] font-semibold text-[var(--ct-ok)]"><Tick />Done</span>
                  : <Chip tone={n <= 0 ? "bad" : "neutral"}>{n < 0 ? "Late" : n === 0 ? "Today" : n === 1 ? "Tomorrow" : `${n}d`}</Chip>} />
            );
          })}
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- marks
export function MarksCard({ marks, exam, href, top }: { marks: SubjectMark[]; exam: string | null; href: string; top?: React.ReactNode }) {
  return (
    <Card title="Latest marks" href={href} className="w-full">
      {top}
      <Columns label={`Marks by subject${exam ? `, ${exam}` : ""}`} values height={140} color={CAT[7]} format={(n) => `${Math.round(n)}%`} empty="No marks yet"
        items={marks.map((m) => ({ key: m.key, label: m.code, value: m.pct, tip: `${m.subject} ${m.pct}%` }))} />
    </Card>
  );
}
