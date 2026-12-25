"use client";
import { useState } from "react";

// Eternity product switcher (shared: the same file is copied into every product's top bar).
// Lists only the products this person can open at this institution (public.link_switcher, 0563). It loads when opened,
// so pages where nobody opens it cost nothing extra.
// url: the institution's own address for CampusTwin / Placement when it chose it and it is live (0901)
type Item = { product: string; name: string; org: string; place: string; url?: string | null };

const HOST: Record<string, string> = { hr: "hrms", finance: "finance", desk: "desk", alumni: "alumni", placement: "placement", ops: "ops", admissions: "admissions" };
const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

// each product's app icon: one colour and a short mark
const LOOK: Record<string, { c: string; t: string }> = {
  campustwin: { c: "#e8312a", t: "CT" }, finance: { c: "#12b85a", t: "₹" }, hr: { c: "#2f6df5", t: "HR" }, desk: { c: "#7c5cff", t: "D" },
  ops: { c: "#f08c2e", t: "Op" }, admissions: { c: "#e0457b", t: "Ad" }, alumni: { c: "#d99a00", t: "Al" }, placement: { c: "#4b5bd6", t: "Pl" },
};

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
      <summary aria-label="Eternity products" title="Eternity products" className="flex cursor-pointer list-none items-center rounded-[9px] p-2 text-cx-text-2 hover:bg-cx-hover hover:text-cx-text [&::-webkit-details-marker]:hidden">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <rect x="1.5" y="1.5" width="5" height="5" rx="1.2" /><rect x="9.5" y="1.5" width="5" height="5" rx="1.2" />
          <rect x="1.5" y="9.5" width="5" height="5" rx="1.2" /><rect x="9.5" y="9.5" width="5" height="5" rx="1.2" />
        </svg>
      </summary>
      {/* opens like an iOS launch film (owner, 25 Dec 2026): the panel grows from the button, then each product's app icon pops in after the last */}
      <style>{`@keyframes eps-panel{from{opacity:0;transform:scale(.92) translateY(-6px)}to{opacity:1;transform:none}}
@keyframes eps-pop{0%{opacity:0;transform:translateY(14px) scale(.55) rotate(-6deg)}60%{opacity:1}100%{opacity:1;transform:none}}
.eps-panel{transform-origin:top right;animation:eps-panel .28s cubic-bezier(.16,1,.3,1)}
.eps-app{animation:eps-pop .55s cubic-bezier(.34,1.56,.64,1) both}
@media (prefers-reduced-motion:reduce){.eps-panel,.eps-app{animation:none}}`}</style>
      <div className="eps-panel absolute right-0 z-40 mt-2 w-[320px] overflow-hidden rounded-[16px] border border-cx-line bg-white p-4 text-cx-text shadow-[0_18px_48px_rgba(0,0,0,0.16)]">
        <p className="mb-3 text-[13px] font-semibold">Eternity products</p>
        {items === null ? (
          <div className="grid grid-cols-3 gap-3" aria-label="Loading">{[0, 1, 2].map((k) => <span key={k} className="mx-auto h-[52px] w-[52px] animate-pulse rounded-[14px] bg-[#eef0f3]" />)}</div>
        ) : others.length === 0 ? (
          <p className="py-2 text-[13px] text-cx-muted">{failed ? "Could not load the list. Try again later." : "No other products here for you."}</p>
        ) : (
          <ul className="grid grid-cols-3 gap-x-2 gap-y-4">
            {others.map((i, n) => {
              const look = LOOK[i.product] ?? { c: "#5b6270", t: i.name.slice(0, 2) };
              return (
                <li key={i.product + i.org} className="eps-app" style={{ animationDelay: `${60 + n * 55}ms` }}>
                  <a href={href(i)} className="group flex flex-col items-center gap-1.5 rounded-[12px] px-1 py-1.5 text-center hover:bg-[#f4f5f7]" title={i.place}>
                    <span className="grid h-[52px] w-[52px] place-items-center rounded-[14px] text-[17px] font-bold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_4px_10px_rgba(0,0,0,0.12)] transition-transform group-hover:scale-105"
                      style={{ background: `linear-gradient(160deg, ${look.c}cc, ${look.c} 55%, ${look.c})` }} aria-hidden>{look.t}</span>
                    <span className="block w-full truncate text-[12px] font-medium leading-4">{i.name.replace(/^Eternity\s+/, "")}</span>
                    {others.filter((o) => o.product === i.product).length > 1 && <span className="block w-full truncate text-[11px] leading-[14px] text-cx-muted">{i.place}</span>}
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </details>
  );
}
