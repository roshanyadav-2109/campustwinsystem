// Small drawn graphs for the dashboards: no chart library, no client JavaScript. Money is light bright green (owner, 25 Dec 2026).
// Each graph carries its own figures for screen readers (aria-label) and a hover title per mark.

export const GREEN = "#14c15f";      // money in, the main colour
export const GREEN_SOFT = "#c9f5da"; // the same, light
export const GREY = "#d9dde3";       // money out, the quiet partner
export const INK = "#14161a";

const short = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1e7) return `${+(n / 1e7).toFixed(a >= 1e8 ? 0 : 1)} Cr`;
  if (a >= 1e5) return `${+(n / 1e5).toFixed(a >= 1e6 ? 0 : 1)} L`;
  if (a >= 1e3) return `${+(n / 1e3).toFixed(0)}K`;
  return `${Math.round(n)}`;
};
export const shortInr = (n: number) => `₹${short(n)}`;

/** Paired bars per month: money in (green) and money out (red), with a light grid and short amounts on the axis. */
export function PairBars({ rows, label, height = 240, width: W = 760, fmt }: { width?: number; rows: { key: string; label: string; a: number; b: number }[]; label: string; height?: number; fmt?: (n: number) => string }) {
  const f = fmt ?? shortInr;
  const H = height, L = 52, B = 26, T = 10;
  const max = Math.max(1, ...rows.flatMap((r) => [r.a, r.b]));
  const top = niceTop(max);
  const step = (W - L) / Math.max(1, rows.length);
  const bw = Math.min(22, step * 0.32);
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const ticks = [0, top / 2, top];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={`${label}: ${rows.map((r) => `${r.label} in ${f(r.a)}, out ${f(r.b)}`).join("; ")}`}>
      <defs><linearGradient id="pb-grey" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ef4a5f" /><stop offset="1" stopColor="#ffb3bd" /></linearGradient><linearGradient id="pb-fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#10b858" /><stop offset="1" stopColor="#7ee6aa" /></linearGradient></defs>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={L} x2={W} y1={y(t)} y2={y(t)} stroke="#dfe2e6" strokeDasharray={t ? "3 5" : undefined} />
          <text x={L - 10} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#7a808a">{f(t)}</text>
        </g>
      ))}
      {rows.map((r, i) => {
        const cx = L + step * i + step / 2;
        return (
          <g key={r.key}>
            <path d={topRound(cx - bw - 2, y(r.a), bw, y(0) - y(r.a))} fill="url(#pb-fade)"><title>{`${r.label}: money in ${f(r.a)}`}</title></path>
            <path d={topRound(cx + 2, y(r.b), bw, y(0) - y(r.b))} fill="url(#pb-grey)"><title>{`${r.label}: money out ${f(r.b)}`}</title></path>
            <text x={cx} y={H - 7} textAnchor="middle" fontSize="11" fill="#7a808a">{r.label}</text>
          </g>
        );
      })}
    </svg>
  );
}

/** A soft green area with its line: a trend (for example fees collected per day). */
export function Area({ points, label, height = 150, color = GREEN }: { points: { label: string; v: number }[]; label: string; height?: number; color?: string }) {
  const W = 520, H = height, P = 6;
  const max = Math.max(1, ...points.map((p) => p.v));
  const x = (i: number) => P + ((W - 2 * P) * i) / Math.max(1, points.length - 1);
  const y = (v: number) => P + (H - 2 * P) * (1 - v / max);
  const line = smooth(points.map((p, i) => [x(i), y(p.v)] as [number, number]));
  const last = points.length ? [x(points.length - 1), y(points[points.length - 1].v)] : null;
  const id = `ar${label.replace(/\W/g, "")}`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={label} >
      <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".42" /><stop offset=".6" stopColor={color} stopOpacity=".12" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
      {points.length > 1 && <path d={`${line} L${x(points.length - 1)},${H} L${x(0)},${H} Z`} fill={`url(#${id})`} />}
      {points.length > 1 && <path d={line} fill="none" stroke={color} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
      {last && <><circle cx={last[0]} cy={last[1]} r="9" fill={color} fillOpacity=".18" /><circle cx={last[0]} cy={last[1]} r="4.5" fill="#fff" stroke={color} strokeWidth="2.5" /></>}
    </svg>
  );
}

/** A tiny line for a figure card. */
export function Spark({ values, color = GREEN }: { values: number[]; color?: string }) {
  if (values.length < 2 || !values.some(Boolean)) return null;
  const W = 96, H = 32, max = Math.max(1, ...values), min = Math.min(0, ...values);
  const x = (i: number) => (W * i) / (values.length - 1);
  const y = (v: number) => 3 + (H - 6) * (1 - (v - min) / (max - min || 1));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={44} preserveAspectRatio="none" aria-hidden className="block">
      <defs><linearGradient id={`sp${color.slice(1)}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".3" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
      <path d={`${smooth(values.map((v, i) => [x(i), y(v)] as [number, number]))} L${W},${H} L0,${H} Z`} fill={`url(#sp${color.slice(1)})`} />
      <path d={smooth(values.map((v, i) => [x(i), y(v)] as [number, number]))} fill="none" stroke={color} strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Parts of a whole as one rounded bar, with the parts listed under it. */
export function ShareBar({ parts, label, fmt }: { parts: { label: string; v: number; color: string; href?: string }[]; label: string; fmt?: (n: number) => string }) {
  const f = fmt ?? shortInr;
  const total = parts.reduce((s, p) => s + Math.max(0, p.v), 0);
  return (
    <div>
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-white" role="img" aria-label={`${label}: ${parts.map((p) => `${p.label} ${f(p.v)}`).join(", ")}`}>
        {total > 0 && parts.filter((p) => p.v > 0).map((p) => <span key={p.label} style={{ width: `${(p.v / total) * 100}%`, background: `linear-gradient(90deg, ${p.color}, ${p.color}b3)` }} title={`${p.label}: ${f(p.v)}`} />)}
      </div>
      <ul className="mt-4 space-y-3">
        {parts.map((p) => (
          <li key={p.label} className="flex items-center gap-3 text-[14px]">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.color }} aria-hidden />
            <span className="min-w-0 flex-1 truncate">{p.href ? <a href={p.href} className="hover:underline">{p.label}</a> : p.label}</span>
            <span className="tabular-nums font-medium">{f(p.v)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A ring with the share in the middle. */
export function Ring({ pct, size = 112, color = GREEN, children }: { pct: number; size?: number; color?: string; children?: React.ReactNode }) {
  const r = 42, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, pct));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden className="-rotate-90">
        <defs><linearGradient id="rg-fade" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#10b858" /><stop offset="1" stopColor="#7ee6aa" /></linearGradient></defs>
        <circle cx="50" cy="50" r={r} fill="none" stroke="#eaf3ee" strokeWidth="11" />
        {p > 0 && <circle cx="50" cy="50" r={r} fill="none" stroke={color === GREEN ? "url(#rg-fade)" : color} strokeWidth="11" strokeLinecap="round" strokeDasharray={`${(c * p) / 100} ${c}`} />}
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  );
}

// A bar with only its top corners rounded.
function topRound(x: number, y: number, w: number, h: number) {
  if (h <= 0) return "";
  const r = Math.min(6, w / 2, h);
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}

// A smooth line through the points (Catmull-Rom as cubic curves), so trends read as curves, not zig-zags.
function smooth(pts: [number, number][]) {
  if (pts.length < 2) return "";
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[Math.max(0, i - 1)], [x1, y1] = pts[i], [x2, y2] = pts[i + 1], [x3, y3] = pts[Math.min(pts.length - 1, i + 2)];
    // the curve never goes past the two amounts it joins (a day without money is a flat line, not a dip under it)
    const hold = (y: number) => Math.max(Math.min(y1, y2), Math.min(Math.max(y1, y2), y));
    d += ` C${(x1 + (x2 - x0) / 6).toFixed(1)},${hold(y1 + (y2 - y0) / 6).toFixed(1)} ${(x2 - (x3 - x1) / 6).toFixed(1)},${hold(y2 - (y3 - y1) / 6).toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`;
  }
  return d;
}

function niceTop(max: number) {
  const p = Math.pow(10, Math.floor(Math.log10(max)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= max) return m * p;
  return 10 * p;
}

/** A spider (radar) graph: one spoke per place the money is, a green shape through the amounts, rings behind it. */
export function Radar({ axes, label, fmt }: { axes: { label: string; v: number }[]; label: string; fmt?: (n: number) => string }) {
  const f = fmt ?? shortInr;
  const n = axes.length;
  if (n < 3) return null;
  const S = 320, C = S / 2, R = n === 3 ? 130 : 104;
  const max = Math.max(1, ...axes.map((a) => a.v));
  const at = (i: number, r: number) => { const t = -Math.PI / 2 + (2 * Math.PI * i) / n; return [C + r * Math.cos(t), C + r * Math.sin(t)] as const; };
  const ring = (k: number) => axes.map((_, i) => at(i, R * k).join(",")).join(" ");
  const pts = axes.map((a, i) => at(i, R * Math.max(0.04, Math.sqrt(Math.max(0, a.v) / max))));
  return (
    <svg viewBox={`-90 -16 ${S + 180} ${n === 3 ? S - 10 : S + 28}`} className="mx-auto block h-auto w-full max-w-[440px] overflow-visible" role="img" aria-label={`${label}: ${axes.map((a) => `${a.label} ${f(a.v)}`).join(", ")}`}>
      <defs><radialGradient id="rd-fade" cx="50%" cy="50%" r="60%"><stop offset="0" stopColor={GREEN} stopOpacity=".55" /><stop offset="1" stopColor={GREEN} stopOpacity=".18" /></radialGradient></defs>
      {[0.25, 0.5, 0.75, 1].map((k) => <polygon key={k} points={ring(k)} fill={k === 1 ? "#ffffff" : "none"} stroke="#dfe2e6" strokeDasharray={k === 1 ? undefined : "3 4"} />)}
      {axes.map((_, i) => { const [x, y] = at(i, R); return <line key={i} x1={C} y1={C} x2={x} y2={y} stroke="#dfe2e6" />; })}
      <polygon points={pts.map((p) => p.join(",")).join(" ")} fill="url(#rd-fade)" stroke={GREEN} strokeWidth="2.5" strokeLinejoin="round" />
      {pts.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="4" fill="#fff" stroke={GREEN} strokeWidth="2.5"><title>{`${axes[i].label}: ${f(axes[i].v)}`}</title></circle>)}
      {axes.map((a, i) => {
        const under = n === 3 && i > 0; // three corners: the lower names stand under their corner, so they never reach the edge
        const [x, y] = under ? [at(i, R)[0], at(i, R)[1] + 26] : at(i, R + 22);
        const anchor = under || Math.abs(x - C) < 8 ? "middle" : x > C ? "start" : "end";
        return (
          <text key={i} x={x} y={y} textAnchor={anchor} fontSize="15" fill="#14161a">
            <tspan x={x} dy={y < C ? "-18" : "-2"}>{a.label.length > 22 ? `${a.label.slice(0, 21)}…` : a.label}</tspan>
            <tspan x={x} dy="18" fontWeight="600">{f(a.v)}</tspan>
          </text>
        );
      })}
    </svg>
  );
}
