"use client";
import { useMemo, useState, useTransition } from "react";
import { setFeature } from "@/app/console/feature-actions";
import type { FeatureNode, FeatureOrg, FeatureTree } from "@/lib/console/features";
import { btnDanger, btnGhost, inputCls } from "./ui";

// Product > module > feature, each with a switch (owner, 31 Dec 2026: like choosing what an access token may do).
// Off at a higher line closes everything under it; the lines under it keep their own setting for when it comes back.
type State = "on" | "off" | "some";
const ALL = "";
const short = (n: string) => n.replace("Eternity ", "");

function Switch({ state, label, disabled, onChange, big }: { state: State; label: string; disabled?: boolean; onChange: (on: boolean) => void; big?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={state === "some" ? "mixed" : state === "on"} aria-label={label} disabled={disabled}
      title={state === "some" ? "On in some institutions only" : undefined}
      onClick={() => onChange(state !== "on")}
      className={`relative shrink-0 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cx-text disabled:cursor-not-allowed ${big ? "h-6 w-11" : "h-5 w-9"} ${state === "on" ? "bg-cx-ok" : state === "some" ? "bg-cx-warn" : "bg-cx-line-strong"}`}>
      <span aria-hidden className={`absolute left-0.5 top-0.5 rounded-full bg-white shadow-sm transition-transform ${big ? "h-5 w-5" : "h-4 w-4"} ${state === "on" ? (big ? "translate-x-5" : "translate-x-4") : state === "some" ? (big ? "translate-x-2.5" : "translate-x-2") : ""}`} />
    </button>
  );
}

export function FeatureSwitchboard({ account, tree, startPlace, canChange }: { account: string; tree: FeatureTree; startPlace?: string; canChange: boolean }) {
  const [orgs, setOrgs] = useState<FeatureOrg[]>(tree.orgs);
  const places = useMemo(() => [...new Set(tree.orgs.map((o) => o.place))].sort(), [tree.orgs]);
  const [place, setPlace] = useState(startPlace && places.includes(startPlace) ? startPlace : places.length === 1 ? places[0] : ALL);
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [asking, setAsking] = useState<string | null>(null);
  const [, start] = useTransition();

  const here = orgs.filter((o) => place === ALL || o.place === place);
  const products = [...new Set(tree.features.map((f) => f.product))].filter((p) => here.some((o) => o.product === p));
  const [picked, setPicked] = useState(products[0] ?? "");
  const product = products.includes(picked) ? picked : products[0] ?? "";
  const nameOf = (p: string) => (p === "campustwin" ? "CampusTwin" : short(tree.features.find((f) => f.product === p && f.key === "*")?.name ?? p));

  const mine = (p: string) => here.filter((o) => o.product === p);
  const stateOf = (p: string, key: string): State => {
    const l = mine(p), off = l.filter((o) => o.off.includes(key)).length;
    return off === 0 ? "on" : off === l.length ? "off" : "some";
  };
  const change = (p: string, key: string, on: boolean) => {
    const ids = mine(p).map((o) => o.org), before = orgs;
    setError(""); setAsking(null);
    setOrgs((all) => all.map((o) => (o.product === p && ids.includes(o.org) ? { ...o, off: on ? o.off.filter((k) => k !== key) : [...new Set([...o.off, key])] } : o)));
    start(async () => {
      const r = await setFeature(account, ids, p, key, on).catch(() => ({ ok: false, message: "Could not save. Try again." }));
      if (!r.ok) { setOrgs(before); setError(r.message ?? "Could not save. Try again."); }
    });
  };

  const fits = (f: FeatureNode) => !f.edition || mine(f.product).some((o) => o.higher === (f.edition === "H"));
  const nodes = tree.features.filter((f) => f.product === product && f.key !== "*" && fits(f));
  const find = q.trim().toLowerCase();
  // a module whose features are all for the other kind of institution is not shown
  const modules = nodes.filter((f) => !f.key.includes(".") && (nodes.some((k) => k.parent === f.key) || !tree.features.some((k) => k.product === product && k.parent === f.key)))
    .map((m) => {
      const kids = nodes.filter((f) => f.parent === m.key), hit = m.name.toLowerCase().includes(find);
      return { m, kids: hit ? kids : kids.filter((k) => k.name.toLowerCase().includes(find)), show: hit || kids.some((k) => k.name.toLowerCase().includes(find)) };
    }).filter((x) => x.show);
  const productOff = product !== "campustwin" && stateOf(product, "*") === "off";

  return (
    <div>
      <div className="mb-4 mt-2 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[22px] font-semibold leading-7 text-cx-text">{tree.name}</h1>
        <div className="flex flex-wrap items-center gap-2">
          {places.length > 1 && (
            <select aria-label="Institution" value={place} onChange={(e) => setPlace(e.target.value)} className={`${inputCls} !w-auto max-w-[320px]`}>
              <option value={ALL}>All institutions</option>
              {places.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          )}
          <input type="search" aria-label="Search features" placeholder="Search features" value={q} onChange={(e) => setQ(e.target.value)} className={`${inputCls} !w-[220px]`} />
        </div>
      </div>
      {error && <p role="alert" className="mb-3 text-[13.5px] font-medium text-cx-bad">{error}</p>}

      <div className="grid items-start gap-4 lg:grid-cols-[232px_minmax(0,1fr)]">
        <ul className="grid gap-1 rounded-[10px] border border-cx-line bg-cx-card p-2 sm:grid-cols-2 lg:sticky lg:top-14 lg:grid-cols-1" aria-label="Products">
          {products.map((p) => {
            const st = p === "campustwin" ? "on" : stateOf(p, "*");
            return (
              <li key={p} className={`flex h-11 items-center gap-2 rounded-md pr-2.5 ${p === product ? "bg-cx-sel" : "hover:bg-cx-raised"}`}>
                <button type="button" aria-current={p === product || undefined} onClick={() => setPicked(p)}
                  className={`h-full min-w-0 flex-1 truncate rounded-md pl-3 text-left text-[14px] ${p === product ? "font-semibold" : "font-medium"} ${st === "off" ? "text-cx-faint" : "text-cx-text"}`}>{nameOf(p)}</button>
                {p !== "campustwin" && <Switch state={st} label={nameOf(p)} disabled={!canChange} onChange={(on) => { setPicked(p); if (on) change(p, "*", true); else setAsking(p); }} />}
              </li>
            );
          })}
        </ul>

        <div className="min-w-0">
          {asking && asking === product && (
            <div role="alertdialog" aria-label={`Switch off ${nameOf(asking)}`} className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-cx-line-strong bg-cx-card px-5 py-3.5">
              <p className="text-[14px] font-medium text-cx-text">Switch off all of {nameOf(asking)}? Nobody there can open it until it is on again. Nothing is deleted.</p>
              <span className="flex gap-2">
                <button type="button" className={btnGhost} onClick={() => setAsking(null)}>Cancel</button>
                <button type="button" className={btnDanger} onClick={() => change(asking, "*", false)}>Switch off</button>
              </span>
            </div>
          )}
          <div className={`grid gap-3 ${productOff ? "opacity-45" : ""}`}>
            {modules.map(({ m, kids }) => {
              const st = stateOf(product, m.key), off = st === "off";
              return (
                <section key={m.key} aria-label={m.name} className="rounded-[10px] border border-cx-line bg-cx-card">
                  <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                    <h2 className={`text-[16px] font-semibold ${off ? "text-cx-muted" : "text-cx-text"}`}>{m.name}</h2>
                    <Switch big state={st} label={m.name} disabled={!canChange || productOff} onChange={(on) => change(product, m.key, on)} />
                  </div>
                  {kids.length > 0 && (
                    <ul className={`grid gap-x-8 border-t border-cx-line px-5 py-2 sm:grid-cols-2 xl:grid-cols-3 ${off && !productOff ? "opacity-45" : ""}`}>
                      {kids.map((k) => (
                        <li key={k.key} className="flex min-h-12 items-center justify-between gap-3 py-1.5">
                          <span className="min-w-0">
                            <span className={`block text-[14px] leading-5 ${stateOf(product, k.key) === "off" ? "text-cx-muted" : "text-cx-text"}`}>{k.name}</span>
                            {k.who && <span className="block text-[12.5px] leading-4 text-cx-muted">{k.who}</span>}
                          </span>
                          <Switch state={off || productOff ? "off" : stateOf(product, k.key)} label={k.name} disabled={!canChange || off || productOff} onChange={(on) => change(product, k.key, on)} />
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
            {modules.length === 0 && <p className="py-10 text-center text-[14px] text-cx-muted">Nothing found</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
