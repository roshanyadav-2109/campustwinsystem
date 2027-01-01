// The row of figures, in a file of its own: client screens use it too.
import { Insight, InsightRow } from "@/ui/kit";

/** A named row of up to four figures: for a position held beside the main one. */
export type FigureBlock = { title: string; value: React.ReactNode; bad?: boolean; word?: string; href?: string; graph?: React.ReactNode; /** attendance: what the institution asks for, and how many subjects are short of their own; a phone shows it as light */ min?: number; short?: number };
export function Figures({ title, right, items }: { title?: string; right?: React.ReactNode; items: (FigureBlock | null | false | undefined)[] }) {
  const shown = items.filter((i): i is FigureBlock => !!i);
  if (!shown.length) return null;
  const row = <InsightRow>{shown.map((i) => <Insight key={i.title} title={i.title} href={i.href} figure={i.value} bad={i.bad} word={i.word}>{i.graph}</Insight>)}</InsightRow>;
  return title ? <section aria-label={title}><div className="mb-3 flex min-h-9 items-center gap-3"><h2 className="ct-h2 mr-auto">{title}</h2>{right}</div>{row}</section> : row;
}
