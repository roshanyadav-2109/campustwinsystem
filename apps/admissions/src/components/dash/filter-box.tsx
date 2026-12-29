"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { Icon, type IconName } from "@/components/icons";
import { Picker, type Option } from "@/components/picker";
import { startWaiting } from "@/components/waiting";

/** One filter: a light grey block (owner, 28 Dec 2026). The choice lives in the address, so a filtered page can be shared. */
export function FilterBox({ name, label, icon, options, value }: { name: string; label: string; icon: IconName; options: Option[]; value: string }) {
  const router = useRouter(), path = usePathname(), now = useSearchParams();
  const [busy, go] = useTransition();
  const pick = (v: string) => { const q = new URLSearchParams(now); if (v) q.set(name, v); else q.delete(name); q.delete("p"); if (`${q}` !== `${now}`) startWaiting(); go(() => router.replace(`${path}?${q}`, { scroll: false })); };
  // the "all" choice carries the filter's own icon, so every line of a list with pictures starts at the same place
  const list = options.some(([, , m]) => m) ? options.map(([v, t, m]): Option => [v, t, m ?? { icon }]) : options;
  return <Picker label={label} value={value} options={list} icon={icon} disabled={busy} onPick={pick} className={`filter-grey h-9 w-full rounded-lg px-3 text-[13px] transition-opacity sm:max-w-[240px] ${busy ? "opacity-50" : ""}`} />;
}

/** Search inside a list, kept in the address like the filters. */
export function SearchBox({ name = "q", placeholder }: { name?: string; placeholder: string }) {
  const router = useRouter(), path = usePathname(), now = useSearchParams();
  const [busy, go] = useTransition();
  return (
    <form
      role="search" className={`filter-grey col-span-2 flex h-9 w-full items-center rounded-lg sm:w-[270px] ${busy ? "opacity-50" : ""}`}
      onSubmit={(e) => { e.preventDefault(); const v = String(new FormData(e.currentTarget).get(name) ?? "").trim(), q = new URLSearchParams(now); if (v) q.set(name, v); else q.delete(name); q.delete("p"); if (`${q}` !== `${now}`) startWaiting(); go(() => router.replace(`${path}?${q}`, { scroll: false })); }}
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
