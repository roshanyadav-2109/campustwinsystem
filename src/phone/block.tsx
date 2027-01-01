"use client";
// One thing in a list on a phone: its face or subject, its name, a line under it, and one button when there is something to do. Only looking is an arrow.
import { Icon } from "@/ui/icon";
import { btnClass } from "@/ui/parts";

type Tone = "good" | "bad" | "soon";
export type PhoneBlock = { title: string; /** the face beside a name */ pic?: React.ReactNode; /** its day, small at the end of the row in place of the arrow (yyyy-mm-dd, or written out) */ on?: string | null; line?: React.ReactNode; chips: ({ text: string; tone?: Tone } | null | false | "" | undefined)[]; act?: string; /** its result at the end of the row, in place of the arrow */ mark?: { text: string; tone?: Tone } | null; /** mail-like lists: not read yet is bold with a blue dot, read is plain and lighter */ unread?: boolean };
export function BlockInside({ title, pic, on, line, chips, act, mark, unread }: PhoneBlock) {
  const looks = act === "View" || act === "Open", day = on ? shortDay(on) : "", atEnd = !!day && !mark && (looks || !act);
  const facts = [!atEnd && day ? { text: day } : null, ...chips].filter((c): c is { text: string; tone?: Tone } => !!c && !!c.text);
  return (
    <>
      <span className={pic ? "ph-who" : undefined} data-read={unread === undefined ? undefined : unread ? "no" : "yes"}>{pic}<span><b>{unread && <span className="sr-only">Not read yet: </span>}{title}</b>{line && <small>{line}</small>}{facts.length > 0 && <span className="ph-chips">{facts.map((c) => <span key={c.text} data-tone={c.tone}>{c.text}</span>)}</span>}</span></span>
      {mark && <span className="ph-mark" data-tone={mark.tone}>{mark.text}</span>}
      {atEnd && <time className="ph-on">{day}</time>}
      {act && !mark && !atEnd && (looks ? <span className="ph-go"><span className="sr-only">{act}</span><Icon name="caret-right" size={16} /></span> : <span className={btnClass(28, "secondary", "ph-btn")}>{act}</span>)}
    </>
  );
}
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** 2026-12-18, or a day already written out (18 Dec 2026) */
const shortDay = (d: string) => (/^\d{4}-/.test(d) ? `${Number(d.slice(8, 10))} ${MON[Number(d.slice(5, 7)) - 1]}` : d.split(" ").slice(0, 2).join(" "));
