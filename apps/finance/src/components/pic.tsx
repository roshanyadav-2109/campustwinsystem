import Link from "next/link";
import { picOf, type PicName } from "@/lib/pictures";

/** A picture of the thing itself (public/pics). The words beside it say the same, so it is silent for screen readers. */
export function Pic({ name, size = 40, className = "" }: { name: PicName; size?: number; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/pics/${name}.webp`} alt="" width={size} height={size} className={`shrink-0 select-none ${className}`} style={{ width: size, height: size }} draggable={false} />;
}

export type Job = { href: string; label: string; pic?: PicName; count?: number };
/** What a person can do here, as pictures: the first thing on a page, so nobody reads a menu to begin (owner, 29 Dec 2026). */
export function Jobs({ items }: { items: Job[] }) {
  if (!items.length) return null;
  return (
    <nav aria-label="Start here" className="mb-3 grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(132px,1fr))] max-sm:grid-cols-3 max-sm:gap-2">
      {items.map((j) => (
        <Link key={j.href + j.label} href={j.href} className="group edge relative flex flex-col items-center gap-2 rounded-xl bg-white px-2 pb-3.5 pt-4 text-center transition-colors hover:border-cx-main hover:bg-cx-hover max-sm:pb-3 max-sm:pt-3">
          <Pic name={j.pic ?? picOf(j.href)} size={86} className="transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:scale-105 max-sm:!h-[64px] max-sm:!w-[64px]" />
          <span className="text-[14px] font-medium leading-5 max-sm:text-[13px]">{j.label}</span>
          {!!j.count && <span className="absolute right-2 top-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-[#e5304b] px-1.5 text-[12px] font-semibold tabular-nums text-white">{j.count > 99 ? "99+" : j.count}</span>}
        </Link>
      ))}
    </nav>
  );
}
