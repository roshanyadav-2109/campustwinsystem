"use client";
import { useEffect, useState } from "react";

// The investor demo's floating switcher (eternity-plans/investor-demo.md). DEMO BUILDS ONLY: rendered by demo-switcher.tsx after
// the build flag and the server-side demo check (src/lib/sandbox.ts). The same file is copied into every product shown in the
// demo (CampusTwin, Finance, HRMS, Alumni, Placement); its styles are its own, so it looks the same in each.
// Choosing a role opens https://demo.<base>/demo-switch?e=&p=&r= (CampusTwin's demo Worker), which signs in as that account.

export type SwitchItem = { edition: string; product: string; role: string; label: string; note: string };

const EDITIONS = [["university", "University"], ["college", "College"], ["school", "School"]] as const;
const PRODUCTS = [["campustwin", "CampusTwin"], ["finance", "Finance"], ["hr", "HRMS"], ["alumni", "Alumni"], ["placement", "Placement"]] as const;
const COOKIE = "ct_demo";   // set by /demo-switch: "<edition>.<product>.<role>"
const nameOf = (list: readonly (readonly [string, string])[], k: string) => list.find(([v]) => v === k)?.[1] ?? k;

const CSS = `
.ctdemo{position:fixed;right:16px;bottom:16px;z-index:9998;font:13px/1.4 Inter,"Segoe UI",system-ui,sans-serif;color:#1b1d1c}
@media print{.ctdemo{display:none}}
.ctdemo *{box-sizing:border-box}
.ctdemo-pill{display:flex;align-items:center;gap:8px;height:36px;padding:0 14px 0 12px;border:1px solid #d5d8dc;border-radius:999px;background:#fff;color:#1b1d1c;font:inherit;font-weight:500;cursor:pointer;box-shadow:0 2px 8px rgb(23 23 26 / .08)}
.ctdemo-pill:hover{background:#f6f7f8}
.ctdemo-mark{width:8px;height:8px;border-radius:2px;background:#c8102e;flex:none}
.ctdemo-muted{color:#5f6261}
.ctdemo-box{position:absolute;right:0;bottom:46px;width:344px;max-height:calc(100dvh - 80px);overflow:auto;border:1px solid #d5d8dc;border-radius:8px;background:#fff;box-shadow:0 12px 32px -8px rgb(23 23 26 / .18),0 2px 6px rgb(23 23 26 / .06);padding:14px}
.ctdemo-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}
.ctdemo-title{font-weight:600;font-size:14px}
.ctdemo-x{border:0;background:none;padding:4px;border-radius:4px;cursor:pointer;color:#5f6261;line-height:0}
.ctdemo-x:hover{background:#f1f2f4}
.ctdemo-lab{font-size:12px;color:#5f6261;margin:12px 0 6px}
.ctdemo-seg{display:grid;border:1px solid #d5d8dc;border-radius:6px;overflow:hidden}
.ctdemo-seg button{border:0;border-left:1px solid #d5d8dc;background:#fff;font:inherit;color:#1b1d1c;padding:7px 4px;cursor:pointer}
.ctdemo-seg button:first-child{border-left:0}
.ctdemo-seg button:hover:not(:disabled){background:#f6f7f8}
.ctdemo-seg button[aria-pressed=true]{background:#eceef1;font-weight:600}
.ctdemo-seg button:disabled{color:#a6a9a8;cursor:default}
.ctdemo-list{border:1px solid #d5d8dc;border-radius:6px;overflow:hidden}
.ctdemo-role{display:block;padding:8px 10px;border-top:1px solid #eceef1;color:inherit;text-decoration:none}
.ctdemo-role:first-child{border-top:0}
.ctdemo-role:hover{background:#f6f7f8}
.ctdemo-role[aria-current=true]{background:#eceef1}
.ctdemo-role b{display:block;font-weight:600}
.ctdemo-role span{display:block;font-size:12px;color:#5f6261}
.ctdemo-foot{margin-top:10px;font-size:11.5px;color:#5f6261}
`;

export function DemoSwitcherPanel({ rows, switchUrl, here }: { rows: SwitchItem[]; switchUrl: string; here: string }) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState<{ e: string; p: string; r: string } | null>(null);
  const [edition, setEdition] = useState("university");
  const [product, setProduct] = useState(here);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const v = new RegExp(`(?:^|;\\s*)${COOKIE}=([a-z_]+)\\.([a-z_]+)\\.([a-z_]+)`).exec(document.cookie);
    if (v) {
      const c = { e: v[1], p: v[2], r: v[3] };
      setCurrent(c);
      setEdition(c.e);
      setProduct(rows.some((x) => x.edition === c.e && x.product === here) ? here : c.p);
    } else if (!rows.some((x) => x.edition === "university" && x.product === here)) setProduct("campustwin");
  }, [rows, here]);

  const has = (e: string, p: string) => rows.some((x) => x.edition === e && x.product === p);
  const roles = rows.filter((x) => x.edition === edition && x.product === product);
  const chosen = current ? rows.find((x) => x.edition === current.e && x.product === current.p && x.role === current.r) : undefined;
  const pillText = chosen ? `${nameOf(EDITIONS, chosen.edition)} · ${chosen.label}` : "Switch view";

  function pickEdition(e: string) {
    setEdition(e);
    if (!has(e, product)) setProduct("campustwin");
  }
  function pickProduct(p: string) {
    setProduct(p);
    if (!has(edition, p)) { const e = EDITIONS.find(([k]) => has(k, p)); if (e) setEdition(e[0]); }
  }
  const href = (x: SwitchItem) => `${switchUrl}?e=${encodeURIComponent(x.edition)}&p=${encodeURIComponent(x.product)}&r=${encodeURIComponent(x.role)}`;

  return (
    <div className="ctdemo" data-nosnippet>
      <style>{CSS}</style>
      {open && (
        <div className="ctdemo-box" role="dialog" aria-label="Demo: switch edition, role or product">
          <div className="ctdemo-head">
            <span className="ctdemo-title">See it as</span>
            <button type="button" className="ctdemo-x" aria-label="Close" onClick={() => setOpen(false)}>
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
            </button>
          </div>
          <div className="ctdemo-lab" style={{ marginTop: 0 }}>Edition</div>
          <div className="ctdemo-seg" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
            {EDITIONS.map(([k, n]) => (
              <button key={k} type="button" aria-pressed={edition === k} onClick={() => pickEdition(k)}>{n}</button>
            ))}
          </div>
          <div className="ctdemo-lab">Product</div>
          <div className="ctdemo-seg" style={{ gridTemplateColumns: "repeat(5, auto)" }}>
            {PRODUCTS.map(([k, n]) => (
              <button key={k} type="button" aria-pressed={product === k} disabled={!EDITIONS.some(([e]) => has(e, k))} onClick={() => pickProduct(k)}
                title={has(edition, k) ? undefined : k === "alumni" || k === "placement" ? "For colleges and universities" : undefined}>{n}</button>
            ))}
          </div>
          <div className="ctdemo-lab">Sign in as</div>
          <div className="ctdemo-list">
            {roles.length === 0 ? (
              <p className="ctdemo-role ctdemo-muted">Not part of this edition.</p>
            ) : roles.map((x) => (
              <a key={x.role} className="ctdemo-role" href={href(x)} aria-current={!!current && current.e === x.edition && current.p === x.product && current.r === x.role}
                onClick={() => setBusy(x.role)}>
                <b>{x.label}{busy === x.role ? " · opening" : ""}</b>
                {x.note && <span>{x.note}</span>}
              </a>
            ))}
          </div>
          <p className="ctdemo-foot">Demo data. Payments use a test gateway; no email, SMS or WhatsApp is sent.</p>
        </div>
      )}
      <button type="button" className="ctdemo-pill" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="ctdemo-mark" aria-hidden="true" />
        <span>Demo</span>
        <span className="ctdemo-muted">{pillText}</span>
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" style={{ transform: open ? "rotate(180deg)" : undefined }}>
          <path d="M3 7.5L6 4.5l3 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </div>
  );
}
