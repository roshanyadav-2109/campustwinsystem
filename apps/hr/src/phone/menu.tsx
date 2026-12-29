"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/icons";
import { Pages, partsOf } from "@/components/rail";
import { whereIs } from "@/lib/nav-match";
import type { Menu, NavArea } from "@/lib/nav";

/** The menu on a phone: a full page of it, opened from the top bar. */
export function PhoneMenu({ menu }: { menu: Menu }) {
  const path = usePathname(), at = whereIs(menu, path)?.page.href;
  const [up, setUp] = useState(false);
  useEffect(() => { document.body.style.overflow = up ? "hidden" : ""; return () => { document.body.style.overflow = ""; }; }, [up]);
  return (
    <div className="lg:hidden print:hidden">
      <button type="button" aria-label={up ? "Close menu" : "Menu"} aria-expanded={up} onClick={() => setUp(!up)} className={`flex h-9 w-9 items-center justify-center rounded-lg text-white ${up ? "bg-[#dc2626]" : ""}`}><Icon name={up ? "x" : "list"} size={20} /></button>
      {up && (
        <nav aria-label="Menu" className="fixed inset-x-0 bottom-0 top-14 z-40 overflow-y-auto bg-white/90 px-4 pb-10 pt-3 text-cx-text backdrop-blur-lg">
          {partsOf(menu).map((p) => (
            <div key={p.id} className="pb-3">
              {p.pages.length > 1 && <p className="px-2.5 pb-1 text-[14px] font-semibold">{p.label}</p>}
              <Pages list={p.pages} at={at} done={() => setUp(false)} />
            </div>
          ))}
        </nav>
      )}
    </div>
  );
}

const DAILY = ["/home", "/attendance", "/approvals", "/leave", "/payslips", "/payroll", "/employees"];
/** The daily pages under the thumb. */
export function PhoneTabs({ menu }: { menu: Menu }) {
  const here = whereIs(menu, usePathname())?.area;
  const all = [...menu.areas, ...menu.groups.flatMap((g) => g.areas)];
  const tabs = DAILY.map((h) => all.find((a) => a.pages[0].href === h)).filter((a): a is NavArea => !!a).slice(0, 4);
  if (tabs.length < 2) return null;
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-cx-line bg-white pb-[env(safe-area-inset-bottom)] lg:hidden print:hidden">
      {tabs.map((e) => (
        <Link key={e.pages[0].href} href={e.pages[0].href} aria-current={e === here ? "page" : undefined} className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-1 pb-2 pt-2.5 text-[11.5px] font-medium ${e === here ? "text-cx-main" : "text-cx-text-2"}`}>
          <Icon name={e.icon} size={22} /><span className="max-w-full truncate px-1 first-letter:uppercase">{e.label.replace(/^My /, "")}</span>
        </Link>
      ))}
    </nav>
  );
}
