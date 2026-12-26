"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

// The title of a Settings page, taken from the Settings list, with the way back. Pages inside a page (a template, a
// developer guide) keep the title of the page they belong to.
export function SettingsTitle({ titles }: { titles: Record<string, string> }) {
  const path = usePathname();
  // working hours and holidays are tabs of the time limits page
  const at = path.startsWith("/settings/hours") || path.startsWith("/settings/holidays") ? "/settings/sla" : path;
  const key = Object.keys(titles).filter((h) => at === h || at.startsWith(h + "/")).sort((a, b) => b.length - a.length)[0];
  if (!key) return null;
  return (
    <div className="mb-4 print:hidden">
      <Link href="/settings" className="text-[13px] text-cx-muted hover:text-cx-text hover:underline">Settings</Link>
      <h1 className="truncate text-[22px] font-semibold leading-8 text-cx-text">{titles[key]}</h1>
    </div>
  );
}
