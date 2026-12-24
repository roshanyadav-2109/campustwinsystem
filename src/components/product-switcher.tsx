"use client";
import { useState } from "react";
import { useDrop } from "@/ui/use-drop";

// Eternity product switcher, CampusTwin's copy (the product apps carry the same component for their dark bar).
// Lists only the products this person can open at this institution (public.link_switcher, 0563). It loads when opened,
// so a page where nobody opens it costs nothing extra.
// url: the institution's own address for CampusTwin / Placement when it chose it and it is live (0901)
type Item = { product: string; name: string; org: string; place: string; url?: string | null };

const HOST: Record<string, string> = { hr: "hrms", finance: "finance", desk: "desk", alumni: "alumni", placement: "placement", ops: "ops", admissions: "admissions" };
const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

function href(i: Item) {
  if (i.url && (i.product === "campustwin" || i.product === "placement")) return `https://${i.url}${i.product === "campustwin" ? "/dashboard" : "/home"}`;
  if (i.product === "campustwin") return `https://${i.org}${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${BASE}/dashboard`;
  const host = HOST[i.product];
  return host ? `https://${host}${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${BASE}/go?org=${encodeURIComponent(i.org)}` : "#";
}

export function ProductSwitcher({ currentOrg }: { currentOrg?: string }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [failed, setFailed] = useState(false);
  const drop = useDrop();
  async function load() {
    if (items) return;
    try {
      const r = await fetch("/api/eternity-products", { cache: "no-store" });
      setFailed(!r.ok);
      setItems(r.ok ? ((await r.json()) as Item[]) : []);
    } catch {
      setFailed(true);
      setItems([]);
    }
  }
  // this campus is the page already open (its address is the first part of the host name)
  const here = currentOrg ?? (typeof window !== "undefined" ? window.location.hostname.split(".")[0] : "");
  const others = (items ?? []).filter((i) => !(i.product === "campustwin" && i.org === here));
  return (
    <details ref={drop} className="relative" onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) void load(); }}>
      <summary aria-label="Eternity products" title="Eternity products" className="sh-ib flex cursor-pointer list-none items-center rounded-sm p-1.5 text-ink-700 hover:bg-panel">
        <svg width="18" height="18" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <rect x="1.5" y="1.5" width="5" height="5" rx="1.2" /><rect x="9.5" y="1.5" width="5" height="5" rx="1.2" />
          <rect x="1.5" y="9.5" width="5" height="5" rx="1.2" /><rect x="9.5" y="9.5" width="5" height="5" rx="1.2" />
        </svg>
      </summary>
      <div className="sh-drop absolute right-0 z-40 mt-1 w-64 overflow-hidden rounded-md border border-hair bg-surface py-1 text-ink-900 shadow-[0_8px_24px_rgba(0,0,0,0.12)]">
        <p className="px-3 pb-1 pt-2 text-[12px] text-ink-500">Eternity products at this institution</p>
        {items === null ? (
          <p className="px-3 py-2 text-[13px] text-ink-500">Loading</p>
        ) : others.length === 0 ? (
          <p className="px-3 py-2 text-[13px] text-ink-500">{failed ? "Could not load the list. Try again later." : "No other products here for you."}</p>
        ) : (
          <ul>
            {others.map((i) => (
              <li key={i.product + i.org}>
                <a href={href(i)} className="block px-3 py-2 hover:bg-panel">
                  <span className="block text-[13.5px] font-medium">{i.name}</span>
                  <span className="block truncate text-[12px] text-ink-500">{i.place}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
