import Link from "next/link";
import { Letter, nameAndNo } from "@/components/people";
import { Face } from "@/components/who";

/** One line of a phone list: who or what, one small line, and what matters most at the right end. */
export function PhoneRow({ href, name, mark, small, end, below, extra }: { href?: string; name: string; /** instead of the name's letter */ mark?: React.ReactNode; small?: React.ReactNode; end?: React.ReactNode; below?: React.ReactNode; /** a button of its own under the row, outside the link */ extra?: React.ReactNode }) {
  const [clean, no] = nameAndNo(name);
  const body = (
    <>
      {mark ?? (no ? <Face id={no} size={42} /> : <Letter name={name} size={42} />)}
      <span className="min-w-0 flex-1"><span className="block truncate text-[14.5px] font-semibold leading-5">{clean}</span>{small && <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[13px] text-cx-text-2 [&>span]:truncate">{small}</span>}{below}</span>
      {end && <span className="flex shrink-0 flex-col items-end gap-1 text-right text-[12.5px]">{end}</span>}
    </>
  );
  return <li>{href ? <Link href={href} className="flex min-h-[66px] items-center gap-3 px-4 py-2.5 active:bg-[#eefaf3]">{body}</Link> : <div className="flex min-h-[66px] items-center gap-3 px-4 py-2.5">{body}</div>}{extra && <div className="pb-2.5 pl-[70px] pr-4 text-[13px]">{extra}</div>}</li>;
}
/** A white block of rows with a heading. Never a count beside a title (owner, 30 Dec 2026). */
export function PhoneGroup({ title, right, children }: { title?: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="edge overflow-hidden rounded-xl bg-white">
      {title && <div className="flex items-center justify-between gap-3 px-4 pb-1 pt-3.5"><h2 className="text-[15.5px] font-semibold tracking-[-0.01em]">{title}</h2>{right}</div>}
      <ul className="divide-y divide-cx-line">{children}</ul>
    </section>
  );
}
/** Numbers side by side, each opening its list. */
export function PhoneStrip({ items }: { items: { label: string; value: number; colour: string; href: string }[] }) {
  return (
    <div className="flex gap-2">
      {items.map((x) => <Link key={x.label} href={x.href} className="edge min-w-0 flex-1 rounded-xl bg-white px-1 py-3 text-center active:bg-[#eefaf3]"><span className="block text-[22px] font-semibold leading-7 tabular-nums" style={{ color: x.value ? x.colour : undefined }}>{x.value.toLocaleString("en-IN")}</span><span className="block truncate text-[12px] text-cx-text-2">{x.label}</span></Link>)}
    </div>
  );
}
