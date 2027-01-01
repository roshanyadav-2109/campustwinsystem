"use client";
// One thing in a list on a phone: its day or face, its name, a line under it, and one button when there is something to do. Only looking is an arrow.
import { Icon } from "@/ui/icon";
import { btnClass } from "@/ui/parts";

type Tone = "good" | "bad" | "soon";
export type PhoneBlock = { title: string; /** the face beside a name */ pic?: React.ReactNode; /** its day as a small calendar leaf, in place of a line of text (yyyy-mm-dd) */ on?: string | null; line?: React.ReactNode; chips: ({ text: string; tone?: Tone } | null | false | "" | undefined)[]; act?: string; /** its result at the end of the row, in place of the arrow */ mark?: { text: string; tone?: Tone } | null };
export function BlockInside({ title, pic, on, line, chips, act, mark }: PhoneBlock) {
  const lead = pic || (on && <DayLeaf iso={on} />);
  const facts = chips.filter((c): c is { text: string; tone?: Tone } => !!c && !!c.text);
  return (
    <>
      <span className={lead ? "ph-who" : undefined}>{lead}<span><b>{title}</b>{line && <small>{line}</small>}{facts.length > 0 && <span className="ph-chips">{facts.map((c) => <span key={c.text} data-tone={c.tone}>{c.text}</span>)}</span>}</span></span>
      {mark && <span className="ph-mark" data-tone={mark.tone}>{mark.text}</span>}
      {act && !mark && (act === "View" || act === "Open" ? <span className="ph-go"><span className="sr-only">{act}</span><Icon name="caret-right" size={16} /></span> : <span className={btnClass(28, "secondary", "ph-btn")}>{act}</span>)}
    </>
  );
}
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** 2026-12-18, or a day already written out (18 Dec 2026) */
export function DayLeaf({ iso }: { iso: string }) {
  const [day, month] = /^\d{4}-/.test(iso) ? [String(Number(iso.slice(8, 10))), MON[Number(iso.slice(5, 7)) - 1]] : iso.split(" ");
  return <time className="ph-day"><b>{day}</b>{month}</time>;
}
