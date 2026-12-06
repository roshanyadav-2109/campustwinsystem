"use client";
// TALK's charts (design Kit: Charts, Pixel, Ranking row). Drawn in the browser from one small read: inline SVG, one
// accent (#3ea6ff), the rest greys; pixel charts use one size (8 px squares, 2 px gaps, 1 px corners) and five fading
// levels; dot matrices use same-size dots. Hover shows the exact value (data-tip; TipHost draws it).
import { useEffect, useState } from "react";
import { Ic } from "@/components/talk/icons";
import { Av, Chg } from "@/components/talk/ui";

const ACC = "#3ea6ff";
const PXC = { hi: "#3ea6ff", on: "rgba(241,241,241,.7)", off: "rgba(255,255,255,.06)" };
const P = 8, G = 2, ST = P + G;
export const LV_HI = ["rgba(255,255,255,.06)", "rgba(62,166,255,.3)", "rgba(62,166,255,.52)", "rgba(62,166,255,.76)", "#3ea6ff"];
export const LV_ON = ["rgba(255,255,255,.06)", "rgba(241,241,241,.25)", "rgba(241,241,241,.45)", "rgba(241,241,241,.7)", "#f1f1f1"];
const lvl = (v: number, mx: number) => (v <= 0 ? 0 : Math.min(4, 1 + Math.floor((3 * v) / Math.max(1, mx))));

/** the hover tip for every [data-tip] inside TALK */
export function TipHost() {
  const [t, setT] = useState<{ html: string; x: number; y: number } | null>(null);
  useEffect(() => {
    const move = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest?.("[data-tip]");
      if (!el) { setT(null); return; }
      setT({ html: el.getAttribute("data-tip") ?? "", x: e.clientX, y: e.clientY });
    };
    document.addEventListener("mousemove", move);
    return () => document.removeEventListener("mousemove", move);
  }, []);
  if (!t) return null;
  const [b, rest] = t.html.split("|");
  return <div id="tip" style={{ display: "block", left: Math.min(t.x + 12, window.innerWidth - 240), top: t.y - 40 }}><b>{b}</b>{rest ? ` · ${rest}` : ""}</div>;
}

/* ---------- line: one axis, gridlines at 0 and half, the last point labelled ---------- */
export function LineChart({ vals, labels, unit = "", h = 180, fmt = (v: number) => String(v), max }: { vals: (number | null)[]; labels?: string[]; unit?: string; h?: number; fmt?: (v: number) => string; max?: number }) {
  const W = 600, H = h, L = 32, R = 48, T = 12, B = 24;
  const nums = vals.map((v) => v ?? 0);
  const mx = max ?? (Math.max(1, ...nums) * 1.15);
  const n = vals.length - 1;
  const x = (i: number) => L + (i * (W - L - R)) / Math.max(1, n), y = (v: number) => T + (H - T - B) * (1 - v / mx);
  // gaps (weeks with no data) carry the line from the last known point
  const first = nums.find((v, i) => vals[i] != null) ?? 0;
  const pts: number[] = [];
  for (let i = 0; i < vals.length; i++) pts.push(vals[i] ?? (i ? pts[i - 1] : first));
  const d = pts.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  return (
    <svg className="c" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Line chart">
      {[0, Math.round(mx / 2)].map((g) => (
        <g key={g}><line x1={L} x2={W - R} y1={y(g)} y2={y(g)} stroke="var(--ch-grid)" /><text x={L - 8} y={y(g) + 4} textAnchor="end" fill="var(--ch-axis)" fontSize="13">{fmt(g)}</text></g>
      ))}
      <path d={d} fill="none" stroke={ACC} strokeWidth="2" strokeLinejoin="round" />
      <circle cx={x(n)} cy={y(pts[n])} r="4" fill={ACC} stroke="var(--raise)" strokeWidth="2" />
      <text x={x(n) + 8} y={y(pts[n]) + 4} fill="var(--ink)" fontSize="14" fontWeight="600">{fmt(pts[n])}{unit}</text>
      {labels && [0, Math.floor(n / 2), n].map((i) => <text key={i} x={x(i)} y={H - 6} textAnchor="middle" fill="var(--ch-axis)" fontSize="13">{labels[i]}</text>)}
      {vals.map((v, i) => <rect key={i} className="hit" x={x(i) - (W - L - R) / Math.max(1, n) / 2} y={T} width={(W - L - R) / Math.max(1, n)} height={H - T - B} fill="transparent"
        data-tip={`${v == null ? "No data" : fmt(v) + unit}|${labels?.[i] ?? ""}`} />)}
    </svg>
  );
}

/* ---------- grey bars with an optional accent; the square names the space ---------- */
export function HBars({ rows, accent = () => false, unit = "" }: { rows: { name: string; n: number; c?: string }[]; accent?: (r: { name: string; n: number }) => boolean; unit?: string }) {
  const mx = Math.max(1, ...rows.map((r) => r.n));
  return <>{rows.map((r, i) => (
    <div className="hbar" key={r.name + i} data-tip={`${r.n}${unit}|${r.name}`}>
      <span className="nm">{r.c && <span className="sq" style={{ background: r.c }} />}<span className="nt">{r.name}</span></span>
      <span className="tr"><span className={`fl${accent(r) ? " ac" : ""}`} style={{ display: "block", width: `${((r.n / mx) * 100).toFixed(1)}%` }} /></span>
      <span className="n">{r.n}{unit}</span>
    </div>
  ))}</>;
}

/* ---------- pixel bars: a column of square pixels per value, lit from the bottom ---------- */
export function PxBars({ vals, labels = [], rows = 14, unit = "" }: { vals: number[]; labels?: string[]; rows?: number; unit?: string }) {
  if (!vals.length) return null;
  const hi = vals.length - 1, mx = Math.max(1, ...vals), imax = vals.indexOf(Math.max(...vals)), bw = ST, gap = ST * 2;
  const W = vals.length * (bw + gap), H = rows * ST + 18 + 16;
  const out: React.ReactNode[] = [];
  vals.forEach((v, i) => {
    const lit = Math.round((v / mx) * rows), x0 = i * (bw + gap), L = i === hi ? LV_HI : LV_ON;
    for (let r = 0; r < rows; r++) {
      const on = r < lit, lv = on ? (r >= lit - 2 && lit > 3 ? 3 : 4) : 0;
      out.push(<rect key={`${i}-${r}`} className={on ? "on" : undefined} x={x0} y={18 + (rows - 1 - r) * ST} width={P} height={P} rx="1"
        fill={i === hi || !on ? L[lv] : L[lv === 4 ? 3 : 2]} style={on ? { animationDelay: `${Math.round((r / rows) * 240 + i * 8)}ms` } : undefined} />);
    }
    if (i === hi || i === imax) out.push(<text key={`t${i}`} x={x0 + bw / 2} y={16 + (rows - lit) * ST - 4} textAnchor="middle" fill={i === hi ? "var(--ink)" : "var(--sec)"} fontSize="12" fontWeight={i === hi ? 600 : 400}>{v}{unit}</text>);
    out.push(<rect key={`h${i}`} x={x0 - gap / 2} y="0" width={bw + gap} height={H} fill="transparent" data-tip={`${v}${unit}|${labels[i] ?? ""}`} />);
    if (labels[i] && (i % 4 === 0 || i === vals.length - 1)) out.push(<text key={`l${i}`} x={x0} y={H - 2} fill="var(--ch-axis)" fontSize="11">{labels[i]}</text>);
  });
  return <div className="pxwrap"><svg className="px" width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ maxWidth: "100%", height: "auto" }} role="img" aria-label="Pixel bars">{out}</svg></div>;
}

/* ---------- horizontal pixel bars: a row of pixels per space, the value at the end ---------- */
export function PxHBars({ rows, cols = 24, hiFirst = false }: { rows: { name: string; n: number; c?: string }[]; cols?: number; hiFirst?: boolean }) {
  const mx = Math.max(1, ...rows.map((r) => r.n));
  return <>{rows.map((r, i) => {
    const lit = Math.max(1, Math.round((r.n / mx) * cols)), col = hiFirst && i === 0 ? PXC.hi : PXC.on, W = cols * ST + 40;
    return (
      <div className="pxh" key={r.name + i} data-tip={`${r.n}|${r.name}`}>
        <span className="nm">{r.c && <span className="sq" style={{ background: r.c }} />}{r.name}</span>
        <svg className="px" width={W} height={P + 4} viewBox={`0 0 ${W} ${P + 4}`} style={{ maxWidth: "100%", height: "auto" }}>
          {Array.from({ length: cols }, (_, c) => <rect key={c} className={c < lit ? "on" : undefined} x={c * ST} y="2" width={P} height={P} rx="1" fill={c < lit ? col : PXC.off}
            style={c < lit ? { animationDelay: `${c * 6}ms` } : undefined} />)}
          <text x={cols * ST + 8} y={P + 2} fill="var(--ink)" fontSize="13" fontWeight="600">{r.n}</text>
        </svg>
      </div>
    );
  })}</>;
}

/* ---------- waffle: 10 x 10 pixels for a share of 100 ---------- */
export function Waffle({ pct }: { pct: number }) {
  const W = 10 * ST - G;
  return (
    <svg className="px" width={W} height={W} viewBox={`0 0 ${W} ${W}`} role="img" aria-label={`${pct} of 100`}>
      {Array.from({ length: 100 }, (_, i) => { const r = Math.floor(i / 10), c = i % 10, on = i < pct;
        return <rect key={i} className={on ? "on" : undefined} x={c * ST} y={(9 - r) * ST} width={P} height={P} rx="1" fill={on ? PXC.hi : PXC.off} style={on ? { animationDelay: `${r * 28}ms` } : undefined} />; })}
    </svg>
  );
}
/** a small pixel bar under a tile number: 10 pixels lit to the share */
export function PxMini({ pct }: { pct: number }) {
  const lit = Math.round(Math.max(0, Math.min(100, pct)) / 10);
  return (
    <svg className="px" width={10 * ST - G} height={P} viewBox={`0 0 ${10 * ST - G} ${P}`} aria-hidden="true">
      {Array.from({ length: 10 }, (_, c) => <rect key={c} className={c < lit ? "on" : undefined} x={c * ST} y="0" width={P} height={P} rx="1" fill={c < lit ? PXC.hi : PXC.off}
        style={c < lit ? { animationDelay: `${c * 24}ms` } : undefined} />)}
    </svg>
  );
}
/** this week and last week, one pixel per post */
export function PxCompare({ a, b }: { a: number; b: number }) {
  const mx = Math.max(1, a, b);
  const row = (n: number, col: string) => (
    <svg className="px" width={mx * ST - G} height={P} viewBox={`0 0 ${mx * ST - G} ${P}`} style={{ maxWidth: "100%", height: "auto" }}>
      {Array.from({ length: mx }, (_, c) => <rect key={c} className={c < n ? "on" : undefined} x={c * ST} y="0" width={P} height={P} rx="1" fill={c < n ? col : PXC.off} style={c < n ? { animationDelay: `${c * 24}ms` } : undefined} />)}
    </svg>
  );
  return (
    <>
      <div className="cmp"><span>This week</span><span style={{ display: "flex", alignItems: "center", gap: 12 }}>{row(a, PXC.hi)}<b>{a}</b></span></div>
      <div className="cmp"><span className="sec">Last week</span><span style={{ display: "flex", alignItems: "center", gap: 12 }}>{row(b, PXC.on)}<span className="sec">{b}</span></span></div>
    </>
  );
}
/** day x hour, same-size dots in five fading levels */
export function DotMatrix({ grid, unit = "questions" }: { grid: number[][]; unit?: string }) {
  const D = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], st = 12, L = 34, T = 18, mx = Math.max(1, ...grid.flat());
  const W = L + 24 * st, H = T + 7 * st;
  return (
    <>
      <div className="pxwrap">
        <svg className="px" width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ maxWidth: "100%", height: "auto" }} role="img" aria-label={`${unit} by day and hour`}>
          {[0, 6, 12, 18].map((h) => <text key={h} x={L + h * st} y="10" fill="var(--ch-axis)" fontSize="11">{h === 0 ? "12a" : h === 12 ? "12p" : h < 12 ? h + "a" : h - 12 + "p"}</text>)}
          {grid.map((row, d) => (
            <g key={d}>
              <text x="0" y={T + d * st + 9} fill="var(--ch-axis)" fontSize="11">{D[d]}</text>
              {row.map((v, h) => <circle key={h} className={v ? "on" : undefined} cx={L + h * st + 4.5} cy={T + d * st + 4.5} r="4.5" fill={LV_HI[lvl(v, mx)]}
                style={v ? { animationDelay: `${h * 8}ms` } : undefined} data-tip={`${v} ${unit}|${D[d]} ${h}:00–${h + 1}:00`} />)}
            </g>
          ))}
        </svg>
      </div>
      <PxLegend levels={LV_HI} a="Fewer" b="More" round />
    </>
  );
}
export function PxLegend({ levels, a = "Fewer", b = "More", round = false }: { levels: string[]; a?: string; b?: string; round?: boolean }) {
  return (
    <div className="pg-legend">{a}<span />{levels.map((c) => <i key={c} style={{ background: c, width: round ? 9 : 8, height: round ? 9 : 8, borderRadius: round ? "50%" : "1px" }} />)}<span />{b}</div>
  );
}

/* ---------- tiles ---------- */
export function Tile({ k, v, change, downIsGood = false, pct }: { k: string; v: React.ReactNode; change: React.ReactNode; downIsGood?: boolean; pct?: number }) {
  return (
    <div className="tile">
      <div className="k">{k}</div><div className="v">{v}</div>
      <div className="d">{typeof change === "string" ? <><Chg t={change} downIsGood={downIsGood} /> vs last period</> : change}</div>
      {pct != null && <PxMini pct={pct} />}
    </div>
  );
}

/* ---------- ranking row: rank, avatar, name, fine-pixel score bar, points ---------- */
const MEDAL = [["#c9a74a", "Gold"], ["#aab2ba", "Silver"], ["#b3805e", "Bronze"]];
function PxScore({ n, mx, hi }: { n: number; mx: number; hi: boolean }) {
  const cols = 18, lit = Math.max(1, Math.round((n / Math.max(1, mx)) * cols));
  return (
    <svg className="px" width={cols * ST - G} height={P} viewBox={`0 0 ${cols * ST - G} ${P}`} style={{ maxWidth: "100%", height: "auto" }} aria-hidden="true">
      {Array.from({ length: cols }, (_, c) => <rect key={c} className={c < lit ? "on" : undefined} x={c * ST} y="0" width={P} height={P} rx="1" fill={c < lit ? (hi ? PXC.hi : PXC.on) : PXC.off}
        style={c < lit ? { animationDelay: `${c * 6}ms` } : undefined} />)}
    </svg>
  );
}
export function RankRow({ rank, name, detail, points, move, mine, hidden, mx }: { rank: number; name: string; detail: string | null; points: number; move: number | null;
  mine: boolean; hidden: boolean; mx: number }) {
  return (
    <div className={`rk${mine ? " me" : ""}`} data-tip={`${points} points|${hidden ? "Hidden" : name}`}>
      <span className="no">{rank <= 3 && <span title={MEDAL[rank - 1][1]} style={{ color: MEDAL[rank - 1][0], display: "inline-grid" }}><Ic k="medal" s={16} /></span>}{rank}</span>
      {hidden ? <span className="av rk-hidden" style={{ width: 32, height: 32, fontSize: 13 }}>?</span> : <Av n={name} s={32} />}
      <span className="who"><b>{mine ? "You" : hidden ? "Hidden" : name}</b><span>{hidden ? "Chose not to be shown" : detail ?? ""}</span></span>
      <span className="bar"><PxScore n={points} mx={mx} hi={mine} /></span>
      <span className="pts">{points}<small>{move == null ? "points" : move === 0 ? <span className="chg flat">same place</span>
        : <><Chg t={(move > 0 ? "+" : "−") + Math.abs(move)} /> <span style={{ color: "var(--sec)" }}>place{Math.abs(move) === 1 ? "" : "s"}</span></>}</small></span>
    </div>
  );
}
