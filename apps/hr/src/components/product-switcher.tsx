"use client";
import { useState } from "react";

// Eternity product switcher (shared: the same file is copied into every product's top bar).
// Lists only the products this person can open at this institution (public.link_switcher, 0563). It loads when opened,
// so pages where nobody opens it cost nothing extra.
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

export function ProductSwitcher({ current, currentOrg, endpoint = "/api/eternity-products" }: { current: string; currentOrg?: string; endpoint?: string }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [failed, setFailed] = useState(false);
  async function load() {
    if (items) return;
    try {
      const r = await fetch(endpoint, { cache: "no-store" });
      setFailed(!r.ok);
      setItems(r.ok ? ((await r.json()) as Item[]) : []);
    } catch {
      setFailed(true);
      setItems([]);
    }
  }
  const others = (items ?? []).filter((i) => !(i.product === current && (!currentOrg || i.org === currentOrg)));
  return (
    <details className="relative" onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) void load(); }}>
      <summary aria-label="Eternity products" title="Eternity products" className="flex cursor-pointer list-none items-center rounded-md p-1.5 text-cx-text-2 hover:bg-cx-hover hover:text-cx-text">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <rect x="1.5" y="1.5" width="5" height="5" rx="1.2" /><rect x="9.5" y="1.5" width="5" height="5" rx="1.2" />
          <rect x="1.5" y="9.5" width="5" height="5" rx="1.2" /><rect x="9.5" y="9.5" width="5" height="5" rx="1.2" />
        </svg>
      </summary>
      <div className="absolute right-0 z-40 mt-1 w-64 overflow-hidden rounded-md border border-cx-line bg-cx-card py-1 text-cx-text shadow-[0_8px_24px_rgba(0,0,0,0.12)]">
        <p className="px-3 pb-1 pt-2 text-[12px] text-cx-muted">Eternity products at this institution</p>
        {items === null ? (
          <p className="px-3 py-2 text-[13px] text-cx-muted">Loading</p>
        ) : others.length === 0 ? (
          <p className="px-3 py-2 text-[13px] text-cx-muted">{failed ? "Could not load the list. Try again later." : "No other products here for you."}</p>
        ) : (
          <ul>
            {others.map((i) => (
              <li key={i.product + i.org}>
                <a href={href(i)} className="block px-3 py-2 hover:bg-cx-raised">
                  <span className="block text-[13.5px] font-medium">{i.name}</span>
                  <span className="block truncate text-[12px] text-cx-muted">{i.place}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
