"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/icons";
import { findArea } from "@/components/area-nav";
import { Pages } from "@/components/rail";
import type { MenuArea } from "@/lib/nav";

/** The menu on a phone: a full page of it, opened from the top bar. */
export function PhoneMenu({ areas }: { areas: MenuArea[] }) {
  const path = usePathname(), at = findArea(path, areas)?.tab.href;
  const [up, setUp] = useState(false);
  useEffect(() => { document.body.style.overflow = up ? "hidden" : ""; return () => { document.body.style.overflow = ""; }; }, [up]);
  return (
    <div className="lg:hidden print:hidden">
      <button type="button" aria-label={up ? "Close menu" : "Menu"} aria-expanded={up} onClick={() => setUp(!up)} className={`flex h-9 w-9 items-center justify-center rounded-lg text-white ${up ? "bg-[#dc2626]" : ""}`}><Icon name={up ? "x" : "list"} size={20} /></button>
      {up && (
        <nav aria-label="Menu" className="fixed inset-x-0 bottom-0 top-14 z-40 overflow-y-auto bg-white/90 px-4 pb-10 pt-3 text-cx-text backdrop-blur-lg">
          {areas.map((a) => (
            <div key={a.id} className="pb-3">
              {a.tabs.length > 1 && a.id !== "settings" && <p className="px-2.5 pb-1 text-[14px] font-semibold">{a.label}</p>}
              <Pages a={a} at={at} done={() => setUp(false)} />
            </div>
          ))}
        </nav>
      )}
    </div>
  );
}
