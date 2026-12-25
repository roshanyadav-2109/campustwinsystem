// Small drawn graphs for the HR dashboard (the same as Finance's, in HR's blue): no chart library, no client JavaScript.
// Each graph carries its own figures for screen readers (aria-label) and a hover title per mark.

export const GREEN = "#3d7bfa";      // HR's one colour (the name is shared with Finance's copy)
export const GREEN_SOFT = "#d6e4ff"; // the same, light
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

/** Paired bars per month: money in (green) and money out (grey), with a light grid and short amounts on the axis. */
export function PairBars({ rows, label, height = 240 }: { rows: { key: string; label: string; a: number; b: number }[]; label: string; height?: number }) {
  const W = 760, H = height, L = 52, B = 26, T = 10;
  const max = Math.max(1, ...rows.flatMap((r) => [r.a, r.b]));
  const top = niceTop(max);
  const step = (W - L) / Math.max(1, rows.length);
  const bw = Math.min(18, step * 0.3);
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const ticks = [0, top / 2, top];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={`${label}: ${rows.map((r) => `${r.label} in ${shortInr(r.a)}, out ${shortInr(r.b)}`).join("; ")}`}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={L} x2={W} y1={y(t)} y2={y(t)} stroke="#eceef1" />
          <text x={L - 10} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#7a808a">{shortInr(t)}</text>
        </g>
      ))}
      {rows.map((r, i) => {
        const cx = L + step * i + step / 2;
        return (
          <g key={r.key}>
            <rect x={cx - bw - 2} y={y(r.a)} width={bw} height={Math.max(0, y(0) - y(r.a))} rx="4" fill={GREEN}><title>{`${r.label}: money in ${shortInr(r.a)}`}</title></rect>
            <rect x={cx + 2} y={y(r.b)} width={bw} height={Math.max(0, y(0) - y(r.b))} rx="4" fill={GREY}><title>{`${r.label}: money out ${shortInr(r.b)}`}</title></rect>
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
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
  const id = `ar${label.replace(/\W/g, "")}`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={label} preserveAspectRatio="none">
      <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".35" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
      {points.length > 1 && <path d={`${line} L${x(points.length - 1)},${H} L${x(0)},${H} Z`} fill={`url(#${id})`} />}
      {points.length > 1 && <path d={line} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}

/** A tiny line for a figure card. */
export function Spark({ values, color = GREEN }: { values: number[]; color?: string }) {
  if (values.length < 2) return null;
  const W = 96, H = 32, max = Math.max(1, ...values), min = Math.min(0, ...values);
  const x = (i: number) => (W * i) / (values.length - 1);
  const y = (v: number) => 3 + (H - 6) * (1 - (v - min) / (max - min || 1));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden className="block">
      <path d={values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ")} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/** Parts of a whole as one rounded bar, with the parts listed under it. */
export function ShareBar({ parts, label }: { parts: { label: string; v: number; color: string; href?: string }[]; label: string }) {
  const total = parts.reduce((s, p) => s + Math.max(0, p.v), 0);
  return (
    <div>
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-[#eef0f3]" role="img" aria-label={`${label}: ${parts.map((p) => `${p.label} ${shortInr(p.v)}`).join(", ")}`}>
        {total > 0 && parts.filter((p) => p.v > 0).map((p) => <span key={p.label} style={{ width: `${(p.v / total) * 100}%`, background: p.color }} title={`${p.label}: ${shortInr(p.v)}`} />)}
      </div>
      <ul className="mt-4 space-y-3">
        {parts.map((p) => (
          <li key={p.label} className="flex items-center gap-3 text-[14px]">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.color }} aria-hidden />
            <span className="min-w-0 flex-1 truncate">{p.href ? <a href={p.href} className="hover:underline">{p.label}</a> : p.label}</span>
            <span className="tabular-nums font-medium">{shortInr(p.v)}</span>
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
        <circle cx="50" cy="50" r={r} fill="none" stroke="#eef0f3" strokeWidth="11" />
        {p > 0 && <circle cx="50" cy="50" r={r} fill="none" stroke={color} strokeWidth="11" strokeLinecap="round" strokeDasharray={`${(c * p) / 100} ${c}`} />}
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  );
}

function niceTop(max: number) {
  const p = Math.pow(10, Math.floor(Math.log10(max)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= max) return m * p;
  return 10 * p;
}
