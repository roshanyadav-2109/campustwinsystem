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
        onChange={(e) => { const q = new URLSearchParams(now); if (e.target.value) q.set(name, e.target.value); else q.delete(name); go(() => router.replace(`${path}?${q}`, { scroll: false })); }}
        className="h-full w-full cursor-pointer appearance-none truncate rounded-lg bg-transparent pl-[34px] pr-9 text-[13px] text-cx-text outline-none sm:max-w-[210px]"
      >
        {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
      <Icon name="chevron-down" size={14} className="pointer-events-none absolute right-3 text-cx-text-2" />
    </span>
  );
}
