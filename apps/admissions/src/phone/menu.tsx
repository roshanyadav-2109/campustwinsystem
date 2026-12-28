"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { openHref, Pages, type RailGroup } from "@/components/rail";

/** The menu on a phone: a full page of it, opened from the top bar. */
export function PhoneMenu({ groups }: { groups: RailGroup[] }) {
  const path = usePathname(), open = openHref(path, groups);
  const [up, setUp] = useState(false);
  useEffect(() => { document.body.style.overflow = up ? "hidden" : ""; return () => { document.body.style.overflow = ""; }; }, [up]);
  return (
    <div className="lg:hidden">
      <button type="button" aria-label={up ? "Close menu" : "Menu"} aria-expanded={up} onClick={() => setUp(!up)} className={`flex h-9 w-9 items-center justify-center rounded-lg ${up ? "bg-[#dc2626] text-white" : "text-cx-text"}`}>
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d={up ? "M5 5l10 10M15 5L5 15" : "M3 5.5h14M3 10h14M3 14.5h14"} /></svg>
      </button>
      {up && (
        <nav aria-label="Menu" className="fixed inset-x-0 bottom-0 top-14 z-40 overflow-y-auto bg-white/90 px-4 pb-10 pt-3 backdrop-blur-lg">
          {groups.map((g) => (
            <div key={g.label} className="pb-3">
              {g.items.length > 1 && <p className="px-3 pb-1 text-[14px] font-semibold text-cx-text">{g.label}</p>}
              <Pages g={g} open={open} done={() => setUp(false)} />
            </div>
          ))}
        </nav>
      )}
    </div>
  );
}
