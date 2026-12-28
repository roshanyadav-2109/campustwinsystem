"use client";
import { useState } from "react";

// The dashboard's two charts. Hover or arrow keys show every value at that point; the same numbers are in the table beside them.
export type Series = { name: string; colour: string; values: number[] };

const kfmt = (n: number) => (n >= 1000 ? `${+(n / 1000).toFixed(1)}K` : String(n));
/** Round axis steps: at most five lines. */
function scale(max: number) {
  const raw = Math.max(1, max) / 4, pow = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, ([1, 2, 2.5, 5, 10].find((m) => m * pow >= raw) ?? 10) * pow);
  const top = Math.ceil(Math.max(1, max) / step) * step;
  return { top, ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step) };
}

function Legend({ series }: { series: Series[] }) {
  return (
    <ul className="flex flex-wrap gap-x-7 gap-y-1.5 text-[12.5px] text-cx-text">
      {series.map((s) => <li key={s.name} className="flex items-center gap-2"><span aria-hidden="true" className="h-[9px] w-[9px] rounded-full" style={{ background: s.colour }} />{s.name}</li>)}
    </ul>
  );
}

function Tip({ at, title, rows, up }: { at: number; title: string; rows: Series[]; up: number }) {
  return (
    <div className="edge pointer-events-none absolute z-10 min-w-[140px] rounded-lg bg-white px-3 py-2 text-[12.5px]" style={{ left: `${at}%`, top: 0, transform: `translateX(${at > 60 ? "calc(-100% - 10px)" : "10px"})` }}>
      <p className="mb-1 text-cx-muted">{title}</p>
      {rows.map((s) => (
        <p key={s.name} className="flex items-center gap-2 leading-5">
          <span aria-hidden="true" className="h-[2.5px] w-3 rounded" style={{ background: s.colour }} />
          <b className="font-semibold tabular-nums text-cx-text">{s.values[up].toLocaleString("en-IN")}</b><span className="whitespace-nowrap text-cx-text-2">{s.name}</span>
        </p>
      ))}
    </div>
  );
}

const W = 460, L = 36, R = 10, T = 12, B = 26;

function Frame({ labels, series, kind }: { labels: string[]; series: Series[]; kind: "line" | "bar" }) {
  const [on, setOn] = useState<number | null>(null);
  const n = labels.length, H = kind === "line" ? 262 : 210;
  const { top, ticks } = scale(Math.max(0, ...series.flatMap((s) => s.values)));
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const band = (W - L - R) / Math.max(1, n);
  const x = (i: number) => (kind === "line" ? L + 12 + (n > 1 ? ((W - L - R - 24) * i) / (n - 1) : 0) : L + band * (i + 0.5));
  const bw = Math.min(14, (band * 0.62) / series.length);
  const near = (px: number) => {
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    return best;
  };
  return (
    <div className="relative mt-4" onPointerLeave={() => setOn(null)}>
      <svg
        viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full rounded outline-offset-4" role="img" tabIndex={0}
        aria-label={`${labels.join(", ")}. ${series.map((s) => `${s.name}: ${s.values.join(", ")}`).join(". ")}`}
        onPointerMove={(e) => { const b = e.currentTarget.getBoundingClientRect(); setOn(near(((e.clientX - b.left) / b.width) * W)); }}
        onKeyDown={(e) => { if (e.key === "ArrowRight") { e.preventDefault(); setOn((v) => Math.min(n - 1, (v ?? -1) + 1)); } if (e.key === "ArrowLeft") { e.preventDefault(); setOn((v) => Math.max(0, (v ?? n) - 1)); } if (e.key === "Escape") setOn(null); }}
        onBlur={() => setOn(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke={t === 0 ? "#8b90a0" : "#eceef3"} strokeWidth="1" />
            <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#3c4152">{kfmt(t)}</text>
          </g>
        ))}
        {labels.map((l, i) => <text key={i} x={x(i)} y={H - 7} textAnchor="middle" fontSize="11" fill="#3c4152">{n > 7 && l.length * 5.8 > band ? (i % Math.ceil((l.length * 6.4) / band) === (n - 1) % Math.ceil((l.length * 6.4) / band) ? l : "") : l.length * 5.8 > band && n > 3 ? `${l.slice(0, Math.max(4, Math.floor(band / 5.8) - 1)).trim()}…` : l}</text>)}
        {kind === "line" && on !== null && <line x1={x(on)} x2={x(on)} y1={T} y2={H - B} stroke="#b6bbc8" strokeWidth="1" />}
        {kind === "line" && series.map((s) => (
          <g key={s.name}>
            <polyline points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} fill="none" stroke={s.colour} strokeWidth="1.8" strokeLinejoin="round" />
            {s.values.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={on === i ? 4.6 : 3.5} fill="#fff" stroke={s.colour} strokeWidth="1.8" />)}
          </g>
        ))}
        {kind === "bar" && series.map((s, k) => s.values.map((v, i) => {
          const left = x(i) - ((bw + 3) * series.length - 3) / 2 + k * (bw + 3), h = y(0) - y(v), r = Math.min(2, h);
          return v > 0 && <path key={`${k}-${i}`} opacity={on === null || on === i ? 1 : 0.45} fill={s.colour} d={`M${left} ${y(0)}V${y(v) + r}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}V${y(0)}z`} />;
        }))}
      </svg>
      {on !== null && <Tip at={(x(on) / W) * 100} title={labels[on]} rows={series} up={on} />}
    </div>
  );
}

export function LineChart(p: { labels: string[]; series: Series[] }) {
  return <><Legend series={p.series} /><Frame {...p} kind="line" /></>;
}
export function BarChart(p: { labels: string[]; series: Series[] }) {
  return <>{p.series.length > 1 && <Legend series={p.series} />}<Frame {...p} kind="bar" /></>;
}
