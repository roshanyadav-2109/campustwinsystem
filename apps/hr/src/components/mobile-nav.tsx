"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon, type IconName } from "@/components/icons";

export type MobileEntry = { href: string; icon: IconName; label: string; exact?: boolean };

// Phones and small tablets: up to four tabs at the bottom for the daily pages, and a Menu tab that
// opens every other page in three short groups (Me, Team, Office). Desktop keeps the sidebar.
const TEAM = new Set(["/approvals", "/employees", "/register", "/leave/team", "/leave/calendar", "/recruitment", "/documents/expiring", "/probation", "/requests"]);
const OFFICE = new Set(["/organisation", "/leave/policy", "/letters", "/attendance/shifts", "/payroll", "/payroll/accounting", "/statutory", "/statutory/options",
  "/statutory/challans", "/opening", "/archive", "/reports", "/settings", "/console"]);
const TAB_ORDER = ["/home", "/attendance", "/approvals", "/leave", "/payslips", "/payroll", "/employees"];

function isOn(path: string, e: MobileEntry) {
  return e.exact ? path === e.href : path === e.href || path.startsWith(e.href + "/");
}

export function MobileNav({ entries }: { entries: MobileEntry[] }) {
  const path = usePathname();
  // The menu belongs to the page it was opened on, so it is closed again after any navigation.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === path;
  const setOpen = (v: boolean | ((o: boolean) => boolean)) => setOpenOn((typeof v === "function" ? v(open) : v) ? path : null);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpenOn(null); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);

  const tabs = TAB_ORDER.map((h) => entries.find((e) => e.href === h)).filter((e): e is MobileEntry => !!e).slice(0, 4);
  const groups: [string, MobileEntry[]][] = [
    ["Me", entries.filter((e) => !TEAM.has(e.href) && !OFFICE.has(e.href))],
    ["Team", entries.filter((e) => TEAM.has(e.href))],
    ["Office", entries.filter((e) => OFFICE.has(e.href))],
  ];
  const tab = "flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-[11.5px]";

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" aria-label="Close the menu" onClick={() => setOpen(false)} className="absolute inset-0 bg-black/30" />
          <div className="absolute inset-x-0 bottom-0 max-h-[80dvh] overflow-y-auto rounded-t-[12px] border-t border-cx-line bg-cx-card px-3 pb-20 pt-3 shadow-[0_-8px_24px_rgba(0,0,0,0.12)]">
            {groups.filter(([, list]) => list.length).map(([title, list]) => (
              <section key={title} className="mb-3">
                <h2 className="px-2 pb-1 text-[12.5px] font-semibold text-cx-muted">{title}</h2>
                <ul className="grid grid-cols-2 gap-1">
                  {list.map((e) => (
                    <li key={e.href}>
                      <Link href={e.href} onClick={() => setOpen(false)} aria-current={isOn(path, e) ? "page" : undefined}
                        className={`flex min-h-11 items-center gap-2.5 rounded-md px-2.5 py-2 text-[13.5px] ${isOn(path, e) ? "bg-cx-sel font-medium text-cx-text" : "text-cx-text-2 hover:bg-cx-hover"}`}>
                        <Icon name={e.icon} size={18} className="shrink-0" />
                        <span className="min-w-0 truncate">{e.label}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      )}
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-50 flex border-t border-cx-line bg-cx-card pb-[env(safe-area-inset-bottom)] lg:hidden">
        {tabs.map((e) => {
          const on = !open && isOn(path, e);
          return (
            <Link key={e.href} href={e.href} aria-current={on ? "page" : undefined} className={`${tab} ${on ? "font-medium text-cx-text" : "text-cx-muted"}`}>
              <Icon name={e.icon} size={20} />
              <span className="max-w-full truncate px-1">{e.label}</span>
            </Link>
          );
        })}
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className={`${tab} ${open ? "font-medium text-cx-text" : "text-cx-muted"}`}>
          <Icon name="overview" size={20} />
          <span>{open ? "Close" : "Menu"}</span>
        </button>
      </nav>
    </>
  );
}
