import Link from "next/link";
import { Letter } from "@/components/dash/marks";

/** One line of a phone list: who or what, one small line, and what matters most at the right end. */
export function PhoneRow({ href, name, mark, small, end, below }: { href?: string; name: string; /** instead of the name's letter */ mark?: React.ReactNode; small?: React.ReactNode; end?: React.ReactNode; below?: React.ReactNode }) {
  const body = (
    <>
      {mark ?? <Letter name={name} size={42} />}
      <span className="min-w-0 flex-1"><span className="block truncate text-[14.5px] font-semibold leading-5">{name}</span>{small && <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[13px] text-cx-text-2 [&>span]:truncate">{small}</span>}{below}</span>
      {end && <span className="flex shrink-0 flex-col items-end gap-1 text-right text-[12.5px]">{end}</span>}
    </>
  );
  return <li>{href ? <Link href={href} className="flex min-h-[66px] items-center gap-3 px-4 py-2.5 active:bg-[#f1f7ff]">{body}</Link> : <div className="flex min-h-[66px] items-center gap-3 px-4 py-2.5">{body}</div>}</li>;
}
/** A white block of rows, with a heading and how many. */
export function PhoneGroup({ title, count, right, children }: { title?: string; count?: number; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="edge overflow-hidden rounded-xl bg-white">
      {title && <div className="flex items-center justify-between gap-3 px-4 pb-1 pt-3.5"><h2 className="text-[15.5px] font-semibold tracking-[-0.01em]">{title}{count !== undefined && <span className="ml-2 font-normal text-cx-muted">{count}</span>}</h2>{right}</div>}
      <ul className="divide-y divide-cx-line">{children}</ul>
    </section>
  );
}
/** Numbers side by side, each opening its list. */
export function PhoneStrip({ items }: { items: { label: string; value: number; colour: string; href: string }[] }) {
  return (
    <div className="edge flex divide-x divide-cx-line rounded-xl bg-white">
      {items.map((x) => <Link key={x.label} href={x.href} className="min-w-0 flex-1 px-1 py-3 text-center active:bg-[#f1f7ff]"><span className="block text-[22px] font-semibold leading-7 tabular-nums" style={{ color: x.value ? x.colour : undefined }}>{x.value.toLocaleString("en-IN")}</span><span className="block truncate text-[12px] text-cx-text-2">{x.label}</span></Link>)}
    </div>
  );
}
