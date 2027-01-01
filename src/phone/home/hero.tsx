// The top of every phone home (owner, 1 Jan 2027, after the Razorpay app): one figure, large, in the middle of a deep blue ground, and under it one or two
// smaller ones. The home itself is a white sheet over it. Each figure opens its own page.
import Link from "@/components/ui/hover-link";
import { Icon } from "@/ui/icon";
import { moodOf } from "../mood";

type Fig = { title: string; value: React.ReactNode; /** what follows the figure: "/120", "40 students" */ word?: string; change?: { by: string; up: boolean }; bad?: boolean; href?: string; min?: number; short?: number };

const isNumber = (v: React.ReactNode) => /^₹?[\d.,]+( ?(%|L|Cr|K))?$/.test(String(v));
/** 91% is a strong 91 and a quiet %. */
function Value({ of: f }: { of: Fig }) {
  const v = String(f.value), at = v.search(/[^\d.,₹]/), main = at > 0 ? v.slice(0, at) : v, rest = v.slice(main.length) + (f.word?.startsWith("/") ? f.word : "");
  return <>{main}{rest && <i>{rest}</i>}</>;
}
const Go = ({ href, children }: { href?: string; children: React.ReactNode }) => (href ? <Link prefetch={false} href={href}>{children}</Link> : <span>{children}</span>);

/** Attendance first when there is a figure for it, otherwise the first figure there is. A figure that is still words ("Not marked yet") is never the large one.
    Attendance brings its minimum: the light behind it turns green, amber or warm red by it, and the minimum is written out when it is close. */
export function Hero({ items }: { items: (Fig | null | false | undefined)[] }) {
  const all = items.filter((i): i is Fig => !!i), ready = all.filter((i) => isNumber(i.value));
  const lead = ready.find((i) => /attendance|marked/i.test(i.title)) ?? ready[0];
  if (!lead) return null;
  const pct = parseFloat(String(lead.value)), mood = lead.min != null ? moodOf(pct, lead.min, lead.short) : undefined;
  const more = ready.filter((i) => i !== lead).slice(0, 2);
  const inside = (f: Fig) => (
    <><small>{f.title}</small><b data-bad={f.bad ? "" : undefined}><Value of={f} /></b>{f.bad && <span className="sr-only">Low</span>}
      {f.change && <em data-up={f.change.up ? "" : undefined}><Icon name={f.change.up ? "solid-arrow-up" : "solid-arrow-down"} size={12} /><span className="sr-only">{f.change.up ? "Up" : "Down"} </span>{f.change.by}</em>}</>
  );
  return <div className="ph-hero" data-mood={mood}><Go href={lead.href}>{inside(lead)}{mood && mood !== "good" && <em className="ph-min">{mood === "near" && pct >= lead.min! + 5 ? `${lead.short} ${lead.short === 1 ? "subject" : "subjects"} short` : `Minimum ${lead.min}%`}</em>}</Go>{more.length > 0 && <ul>{more.map((f) => <li key={f.title}><Go href={f.href}>{inside(f)}</Go></li>)}</ul>}</div>;
}
