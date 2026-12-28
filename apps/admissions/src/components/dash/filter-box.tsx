"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { Icon, type IconName } from "@/components/icons";

/** One filter: a white box with a very thin black edge. The choice lives in the address, so a filtered page can be shared. */
export function FilterBox({ name, label, icon, options, value }: { name: string; label: string; icon: IconName; options: [string, string][]; value: string }) {
  const router = useRouter(), path = usePathname(), now = useSearchParams();
  const [busy, go] = useTransition();
  return (
    <span className={`edge relative inline-flex h-9 w-full items-center rounded-lg bg-white transition-opacity sm:w-auto ${busy ? "opacity-50" : ""}`}>
      <Icon name={icon} size={15} className="pointer-events-none absolute left-3 text-cx-text-2" />
      <select
        aria-label={label} value={value} disabled={busy}
        onChange={(e) => { const q = new URLSearchParams(now); if (e.target.value) q.set(name, e.target.value); else q.delete(name); q.delete("p"); go(() => router.replace(`${path}?${q}`, { scroll: false })); }}
        className="h-full w-full cursor-pointer appearance-none truncate rounded-lg bg-transparent pl-[34px] pr-9 text-[13px] text-cx-text outline-none sm:max-w-[210px]"
      >
        {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
      <Icon name="chevron-down" size={14} className="pointer-events-none absolute right-3 text-cx-text-2" />
    </span>
  );
}

/** Search inside a list, kept in the address like the filters. */
export function SearchBox({ name = "q", placeholder }: { name?: string; placeholder: string }) {
  const router = useRouter(), path = usePathname(), now = useSearchParams();
  const [busy, go] = useTransition();
  return (
    <form
      role="search" className={`edge col-span-2 flex h-9 w-full items-center rounded-lg bg-white sm:w-[270px] ${busy ? "opacity-50" : ""}`}
      onSubmit={(e) => { e.preventDefault(); const v = String(new FormData(e.currentTarget).get(name) ?? "").trim(), q = new URLSearchParams(now); if (v) q.set(name, v); else q.delete(name); q.delete("p"); go(() => router.replace(`${path}?${q}`, { scroll: false })); }}
    >
      <input key={now.get(name) ?? ""} name={name} type="search" defaultValue={now.get(name) ?? ""} maxLength={60} placeholder={placeholder} aria-label={placeholder} className="h-full min-w-0 flex-1 rounded-lg bg-transparent pl-3 text-[13px] text-cx-text outline-none placeholder:text-cx-muted" />
      <button aria-label="Search" className="flex h-full w-9 items-center justify-center rounded-lg text-cx-text hover:bg-cx-hover"><Icon name="search" size={15} /></button>
    </form>
  );
}
/** The row that holds filters. */
export function Filters({ children }: { children: React.ReactNode }) {
  return <div className="mb-4 grid grid-cols-2 gap-2.5 sm:flex sm:flex-wrap">{children}</div>;
}
