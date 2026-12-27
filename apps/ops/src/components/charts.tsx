import Link from "next/link";

// Small drawn graphs in the Operations colour, the same kind as HR's and Finance's: no chart library, no client JavaScript.
// Each graph carries its figures for screen readers and a hover title for each mark.
export const MARK = "#1096aa";
export const SOFT = "#a9dfe7";
export const GREY = "#cdd2d9";
export const LATE = "#e5484d";

const num = (n: number) => Math.round(n).toLocaleString("en-IN");

/** Columns side by side for each label: one series, or two (done against planned, in against out). */
export function Columns({ rows, a, b, label, height = 190 }: { rows: { label: string; a: number; b?: number }[]; a: string; b?: string; label: string; height?: number }) {
  const W = 520, H = height, L = 34, B = 24, T = 18;
  const top = niceTop(Math.max(1, ...rows.flatMap((r) => [r.a, r.b ?? 0])));
  const step = (W - L) / Math.max(1, rows.length);
  const bw = Math.min(b ? 24 : 34, step * (b ? 0.32 : 0.56));
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const every = Math.ceil(rows.length / 12);
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={`${label}: ${rows.map((r) => `${r.label} ${a} ${num(r.a)}${b ? `, ${b} ${num(r.b ?? 0)}` : ""}`).join("; ")}`}>
        {(top >= 2 ? [0, top / 2, top] : [0, top]).map((t) => (
          <g key={t}>
            <line x1={L} x2={W} y1={y(t)} y2={y(t)} stroke="#dfe2e6" strokeDasharray={t ? "3 5" : undefined} />
            <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#666b75">{+t.toFixed(1)}</text>
          </g>
        ))}
        {rows.map((r, i) => {
          const cx = L + step * i + step / 2;
          const x = b ? cx - bw - 1.5 : cx - bw / 2;
          return (
            <g key={r.label + i}>
              <path d={topRound(x, y(r.a), bw, y(0) - y(r.a))} fill={MARK}><title>{`${r.label}: ${a} ${num(r.a)}`}</title></path>
              {b && <path d={topRound(cx + 1.5, y(r.b ?? 0), bw, y(0) - y(r.b ?? 0))} fill={GREY}><title>{`${r.label}: ${b} ${num(r.b ?? 0)}`}</title></path>}
              {rows.length <= 8 && r.a > 0 && <text x={x + bw / 2} y={y(r.a) - 5} textAnchor="middle" fontSize="11" fontWeight="600" fill="#18181b">{num(r.a)}</text>}
              {b && rows.length <= 8 && (r.b ?? 0) > 0 && <text x={cx + 1.5 + bw / 2} y={y(r.b ?? 0) - 5} textAnchor="middle" fontSize="11" fill="#4b4f58">{num(r.b ?? 0)}</text>}
              {i % every === 0 && <text x={cx} y={H - 6} textAnchor="middle" fontSize="11" fill="#666b75">{r.label}</text>}
            </g>
          );
        })}
      </svg>
      {b && (
        <p className="mt-2 flex gap-4 text-[12.5px] text-cx-text-2" aria-hidden>
          <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-[3px]" style={{ background: MARK }} />{a}</span>
          <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-[3px]" style={{ background: GREY }} />{b}</span>
        </p>
      )}
    </div>
  );
}

/** One bar for each thing, longest first if the page sorts it so. With `href` a line opens its list; `late` draws it red. */
export function Bars({ rows, label, max }: { rows: { label: string; v: number; href?: string; late?: boolean; text?: string }[]; label: string; max?: number }) {
  const top = max ?? Math.max(1, ...rows.map((r) => r.v));
  return (
    <ul aria-label={label} className="space-y-3">
      {rows.map((r) => {
        const body = (
          <>
            <span className="mb-1.5 flex justify-between gap-3 text-[13px]"><span className="truncate text-cx-text">{r.label}</span><span className="shrink-0 font-semibold tabular-nums text-cx-text">{r.text ?? num(r.v)}</span></span>
            <span className="block h-2 rounded-full bg-white"><span className="block h-2 rounded-full" style={{ width: `${Math.min(100, r.v > 0 ? Math.max(2, (r.v / top) * 100) : 0)}%`, background: r.late ? LATE : MARK }} /></span>
          </>
        );
        return <li key={r.label}>{r.href ? <Link href={r.href} className="block [&_span:first-child>span:first-child]:hover:underline">{body}</Link> : body}</li>;
      })}
    </ul>
  );
}

/** Parts of a whole as one bar, with the parts listed under it. */
export function ShareBar({ parts, label }: { parts: { label: string; v: number; color: string; href?: string }[]; label: string }) {
  const total = parts.reduce((s, p) => s + Math.max(0, p.v), 0);
  return (
    <div>
      <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-white" role="img" aria-label={`${label}: ${parts.map((p) => `${p.label} ${num(p.v)}`).join(", ")}`}>
        {total > 0 && parts.filter((p) => p.v > 0).map((p) => <span key={p.label} style={{ width: `${(p.v / total) * 100}%`, background: p.color }} title={`${p.label}: ${num(p.v)}`} />)}
      </div>
      <ul className="mt-4 space-y-2.5">
        {parts.map((p) => (
          <li key={p.label} className="flex items-center gap-2.5 text-[13px]">
            <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: p.color }} aria-hidden />
            <span className="min-w-0 flex-1 truncate">{p.href ? <Link href={p.href} className="hover:underline">{p.label}</Link> : p.label}</span>
            <span className="font-semibold tabular-nums">{num(p.v)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A ring with the share in the middle and its figures beside it. */
export function Ring({ part, whole, label, facts }: { part: number; whole: number; label: string; facts: { label: string; v: React.ReactNode }[] }) {
  const r = 42, c = 2 * Math.PI * r, pct = whole > 0 ? Math.max(0, Math.min(100, Math.round((part / whole) * 100))) : 0;
  return (
    <div className="flex flex-wrap items-center gap-5">
      <div className="relative h-[112px] w-[112px] shrink-0" role="img" aria-label={`${label}: ${part} of ${whole}`}>
        <svg viewBox="0 0 100 100" width={112} height={112} aria-hidden className="-rotate-90">
          <circle cx="50" cy="50" r={r} fill="none" stroke="#ffffff" strokeWidth="11" />
          {pct > 0 && <circle cx="50" cy="50" r={r} fill="none" stroke={MARK} strokeWidth="11" strokeLinecap="round" strokeDasharray={`${(c * pct) / 100} ${c}`} />}
        </svg>
        <div className="absolute inset-0 grid place-items-center text-center"><span><b className="block text-[22px] font-semibold leading-6 tabular-nums">{pct}%</b><span className="text-[11.5px] tabular-nums text-cx-muted">{part}/{whole}</span></span></div>
      </div>
      <dl className="space-y-2.5 text-[13px]">{facts.map((f) => <div key={f.label}><dt className="text-cx-muted">{f.label}</dt><dd className="font-semibold tabular-nums">{f.v}</dd></div>)}</dl>
    </div>
  );
}

/** The grey block a graph sits in; where it leads, the title is the link. */
export function Card({ title, href, className = "", children }: { title: string; href?: string; className?: string; children: React.ReactNode }) {
  return (
    <section className={`min-w-0 rounded-[14px] bg-cx-block p-5 ${className}`}>
      <h2 className="mb-4 text-[15px] font-semibold">{href ? <Link href={href} className="hover:underline">{title}</Link> : title}</h2>
      {children}
    </section>
  );
}

// A bar with only its top corners rounded.
function topRound(x: number, y: number, w: number, h: number) {
  if (h <= 0) return "";
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}
function niceTop(max: number) {
  const p = Math.pow(10, Math.floor(Math.log10(max)));
  for (const m of [1, 2, 3, 4, 5, 6, 8, 10]) if (m * p >= max) return m * p;
  return 10 * p;
}
