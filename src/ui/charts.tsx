// CampusTwin report charts (Semrush-style): a trend with a soft area, columns, a ranked bar list, a donut and a
// 100% stacked bar. Dependency-free, server and client safe (no hooks), drawn in code. Each one names its data
// for screen readers (role="img" + aria-label) and shows values on hover with CSS only. Styles: ct.css "charts".
// Colours: the category palette (indigo, mint, lilac, orange, grey). Every chart takes `empty` for the calm
// one-line state shown when there is nothing to draw. Re-exported from src/ui/parts.tsx.
import Link from "@/components/ui/hover-link";

// owner, 4 Dec: ONE hue per section; parts of a whole are shades of that hue (deep, then lighter)
/** k-th shade of one hue: 100%, 62%, 38%, 22% of the colour on white. */
export const shade = (color: string, k: number) => [color, `color-mix(in srgb, ${color} 62%, white)`, `color-mix(in srgb, ${color} 38%, white)`, `color-mix(in srgb, ${color} 22%, white)`][Math.min(k, 3)];
const C = ["var(--ct-c1)", "var(--ct-c2)", "var(--ct-c3)", "var(--ct-c4)", "var(--ct-c5)", "var(--ct-c6)", "var(--ct-c7)", "var(--ct-c8)", "var(--ct-c9)", "var(--ct-c10)"] as const;
const n0 = (n: number) => Number(n).toLocaleString("en-IN");
const pctText = (n: number) => `${Math.round(n)}%`;

// Nothing to draw: the chart's own frame, faded, with a 2 to 3 word line over it ("No fees yet").
function ChartEmpty({ text, kind = "cols", height = 120 }: { text: string; kind?: "trend" | "cols" | "bars" | "donut"; height?: number }) {
  const shape = kind === "donut" ? (
    <svg width="96" height="96" viewBox="0 0 96 96" aria-hidden><circle cx="48" cy="48" r="39" fill="none" stroke="#eceeed" strokeWidth="14" /></svg>
  ) : kind === "bars" ? (
    <div className="flex w-full flex-col gap-3" aria-hidden>{[88, 70, 56, 40].map((w, i) => <i key={i} className="block h-2 rounded-[4px] bg-[#eceeed]" style={{ width: `${w}%` }} />)}</div>
  ) : kind === "trend" ? (
    <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="h-full w-full" aria-hidden>
      <path d="M0 30 L14 26 L28 28 L42 20 L56 23 L70 15 L84 18 L100 12 L100 40 L0 40 Z" fill="#f1f2f2" />
      <path d="M0 30 L14 26 L28 28 L42 20 L56 23 L70 15 L84 18 L100 12" fill="none" stroke="#e3e5e4" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  ) : (
    <div className="flex h-full w-full items-end gap-[6px]" aria-hidden>{[40, 62, 48, 74, 56, 84, 66, 50, 70, 58].map((h, i) => <i key={i} className="block flex-1 rounded-t-[3px] bg-[#eceeed]" style={{ height: `${h}%` }} />)}</div>
  );
  return (
    <div className={`ct-chart-empty is-${kind}`} style={{ height: kind === "donut" ? undefined : height }} role="img" aria-label={text}>
      {shape}
      <span>{text}</span>
    </div>
  );
}

// A readable scale: three ticks (bottom, middle, top) on round numbers; min/max fix an end, cap limits the top.
function scale(values: number[], opts: { min?: number; max?: number; cap?: number }) {
  let lo = opts.min ?? Math.min(...values), hi = opts.max ?? Math.max(...values);
  if (opts.min == null && lo > 0 && lo < (hi - lo) * 0.6) lo = 0;
  if (hi <= lo) { hi = lo + 1; if (opts.min == null) lo = Math.max(0, lo - 1); }
  const raw = (hi - lo) / 2;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  let a = opts.min ?? Math.floor(lo / step) * step;
  // the top is an even number of steps above the bottom, so the middle tick is a round number too
  let b = opts.max ?? a + 2 * step * Math.max(1, Math.ceil((hi - a) / (2 * step)));
  if (opts.cap != null && b > opts.cap) { b = opts.cap; if (opts.min == null) a = Math.min(a, b - 2 * step); }
  if (a < 0 && Math.min(...values) >= 0) a = 0;
  return { lo: a, hi: b, ticks: [a, (a + b) / 2, b], y: (v: number) => (b === a ? 0 : ((v - a) / (b - a)) * 100) };
}
// The y-axis column is as wide as its longest label (12px digits are about 7px wide).
const axisW = (labels: string[]) => ({ width: Math.max(24, Math.max(...labels.map((l) => l.length)) * 7 + 2) });

// ------------------------------------------------------------------ AreaTrend
// A line over time with a soft area under it. Y ticks at bottom, middle and top as faint lines; dates under it at
// start, middle and end; the last point carries a dot. Hover a day for its value.
export type TrendPoint = { label: string; value: number; tip?: string };
export function AreaTrend({ points, label, format = n0, min, max, cap, height = 180, color = C[0], empty = "No data yet" }: {
  points: TrendPoint[]; label: string; format?: (n: number) => string; min?: number; max?: number; cap?: number;
  height?: number; color?: string; empty?: string;
}) {
  if (!points.length) return <ChartEmpty text={empty} kind="trend" height={height} />;
  const s = scale(points.map((p) => p.value), { min, max, cap });
  const n = points.length;
  const x = (i: number) => ((i + 0.5) / n) * 100;
  const y = (v: number) => 100 - Math.max(0, Math.min(100, s.y(v)));
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(2)} ${y(p.value).toFixed(2)}`).join(" ");
  const area = `${line} L${x(n - 1).toFixed(2)} 100 L${x(0).toFixed(2)} 100 Z`;
  const last = points[n - 1];
  const marks = n > 2 ? [0, Math.floor((n - 1) / 2), n - 1] : points.map((_, i) => i);
  const aria = `${label}: ${n} points from ${points[0].label} to ${last.label}; latest ${format(last.value)}; lowest ${format(Math.min(...points.map((p) => p.value)))}, highest ${format(Math.max(...points.map((p) => p.value)))}`;
  return (
    <figure className="ct-chart" role="img" aria-label={aria} style={{ ["--c" as string]: color } as React.CSSProperties}>
      <div className="ct-plotwrap">
        <div className="ct-yaxis" aria-hidden style={axisW(s.ticks.map(format))}>{s.ticks.map((t, i) => <span key={i} style={{ bottom: `${s.y(t)}%` }}>{format(t)}</span>)}</div>
        <div className="ct-plot" style={{ height }}>
          {s.ticks.map((t, i) => <i key={i} className="ct-grid" style={{ bottom: `${s.y(t)}%` }} aria-hidden />)}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            <path d={area} fill={color} fillOpacity={0.1} />{/* big areas light, the line deep */}
            <path d={line} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
          </svg>
          <span className="ct-trend-last" style={{ left: `${x(n - 1)}%`, bottom: `${100 - y(last.value)}%` }} aria-hidden />
          <div className="ct-hits" aria-hidden>
            {points.map((p, i) => (
              <span key={i} className="ct-hit">
                <i style={{ bottom: `${100 - y(p.value)}%` }} />
                <b className={i > n * 0.7 ? "is-end" : i < n * 0.3 ? "is-start" : ""}>{p.tip ?? `${p.label} ${format(p.value)}`}</b>
              </span>
            ))}
          </div>
        </div>
        <span aria-hidden />
        <div className="ct-xaxis" aria-hidden>
          {marks.map((i) => <span key={i} style={{ left: `${x(i)}%` }} className={i === 0 && n > 2 ? "is-first" : i === n - 1 && n > 2 ? "is-last" : ""}>{points[i].label}</span>)}
        </div>
      </div>
    </figure>
  );
}

// ------------------------------------------------------------------ Columns
// Vertical bars with their label underneath. `parts` + `series` stack a column (girls and boys); `highlight`
// draws one column solid and the rest in a tint. `values` prints each total above its column (few columns only).
export type Column = { key: string; label: string; value: number; parts?: number[]; tip?: string; group?: string };
export function Columns({ items, label, series, groups, highlight, values = false, format = n0, height = 160, color, empty = "No data yet", onBar }: {
  items: Column[]; label: string; series?: { label: string; color: string }[]; groups?: { key: string; label: string }[]; highlight?: string; values?: boolean; onBar?: (key: string) => void;
  format?: (n: number) => string; height?: number; color?: string; empty?: string;
}) {
  const total = items.reduce((a, c) => a + Math.max(0, c.value), 0);
  if (!items.length || total === 0) return <ChartEmpty text={empty} kind="cols" height={height} />;
  const s = scale(items.map((c) => c.value), { min: 0 });
  const aria = `${label}: ${items.map((c) => `${c.label} ${format(c.value)}`).join("; ")}`;
  const tint = highlight != null;
  return (
    <figure className={`ct-chart${values ? " pt-5" : ""}`} role="img" aria-label={aria}>
      <div className="ct-plotwrap">
        <div className="ct-yaxis" aria-hidden style={axisW(s.ticks.map(format))}>{s.ticks.map((t, i) => <span key={i} style={{ bottom: `${s.y(t)}%` }}>{format(t)}</span>)}</div>
        <div className="ct-plot" style={{ height }}>
          {s.ticks.map((t, i) => <i key={i} className="ct-grid" style={{ bottom: `${s.y(t)}%` }} aria-hidden />)}
          <div className="ct-bars" aria-hidden={onBar ? undefined : true}>
            {items.map((c, i) => {
              const h = s.y(Math.max(0, c.value));
              const parts = c.parts && series ? c.parts : [c.value];
              const sum = parts.reduce((a, b) => a + Math.max(0, b), 0) || 1;
              const solid = !tint || c.key === highlight;
              return (
                <span key={c.key} className={`ct-bar${onBar ? " is-pick" : ""}`} data-g={c.group} style={{ ["--i" as string]: i } as React.CSSProperties}
                  {...(onBar ? { role: "button", tabIndex: 0, "aria-label": `${c.label}: open sections`, onClick: () => onBar(c.key), onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onBar(c.key); } } } : {})}>
                  <span className="ct-bar-stack" style={{ height: `${Math.max(c.value > 0 ? 1.5 : 0, h)}%` }}>
                    {parts.map((p, k) => (
                      <i key={k} style={(() => { const deep = series ? series[k]?.color ?? shade(C[0], k) : color ?? C[0]; return { display: p > 0 ? undefined : "none", flexGrow: p / sum, background: solid ? deep : `color-mix(in srgb, ${deep} 35%, white)` }; })()}></i>
                    ))}
                    {values && <em data-s="all">{format(c.value)}</em>}
                    {values && series && c.parts && series.length === 2 && <><em data-s="0">{format(c.parts[0] ?? 0)}</em><em data-s="1">{format(c.parts[1] ?? 0)}</em></>}
                  </span>
                  <b>{c.tip ?? `${c.label} ${format(c.value)}${c.parts && series ? ` (${series.map((x, k) => `${x.label} ${format(c.parts![k] ?? 0)}`).join(", ")})` : ""}`}</b>
                </span>
              );
            })}
          </div>
        </div>
        <span aria-hidden />
        <div className="ct-collabels" aria-hidden>{items.map((c) => <span key={c.key}>{c.label}</span>)}</div>
      </div>
      {series && (
        // Semrush-style legend: a checkbox chip per part, no number beside it; untick to hide that part of every bar
        // (CSS only, works without script). Exact numbers are in each bar's hover.
        <div className="ct-togs" role="group" aria-label={`${label}: show or hide`}>
          {groups && groups.length > 0 && (
            // a deeper filter: show one stage of the school at a time (CSS only, no reload)
            <span className="ct-seg ct-gsel" role="radiogroup" aria-label={`${label}: stage`}>
              <label><input type="radio" name={`g-${label}`} value="" defaultChecked />All</label>
              {groups.map((g) => <label key={g.key}><input type="radio" name={`g-${label}`} value={g.key} />{g.label}</label>)}
            </span>
          )}
          {series.map((x, k) => (
            <label key={x.label} className="ct-tog" style={{ ["--c" as string]: x.color } as React.CSSProperties}>
              <input type="checkbox" defaultChecked data-k={k} aria-label={`Show ${x.label}`} />
              <span className="ct-tog-box" aria-hidden />{x.label}
            </label>
          ))}
        </div>
      )}
    </figure>
  );
}

// ------------------------------------------------------------------ BarList
// Ranked horizontal bars, Semrush "Top pages": label on the left, bar in the middle, value on the right.
// A row opens a page when it has `href`. `color` per row picks a meaning colour (low attendance in burnt orange).
export type BarItem = { key: string; label: string; value: number; text?: string; href?: string; color?: string; note?: string };
export function BarList({ items, label, max, format = n0, color, empty = "No data yet", limit }: {
  items: BarItem[]; label: string; max?: number; format?: (n: number) => string; color?: string; empty?: string; limit?: number;
}) {
  const shown = limit ? items.slice(0, limit) : items;
  if (!shown.length || shown.every((b) => !b.value)) return <ChartEmpty text={empty} kind="bars" height={110} />;
  const top = max ?? Math.max(...shown.map((b) => b.value), 1);
  // one label and one value column for every row, so the bars line up (about 7.5px a character at 14px)
  const cols = {
    gridTemplateColumns: `${Math.min(180, Math.max(32, Math.max(...shown.map((b) => b.label.length)) * 7.5))}px minmax(40px, 1fr) ${Math.max(36, Math.max(...shown.map((b) => (b.text ?? format(b.value)).length)) * 8.5)}px`,
  };
  return (
    <ul className="ct-barlist" aria-label={`${label}: ${shown.map((b) => `${b.label} ${b.text ?? format(b.value)}`).join("; ")}`}>
      {shown.map((b, i) => {
        const inner = (
          <>
            <span className="ct-bl-label" title={b.note ?? b.label}>{b.label}</span>
            <span className="ct-bl-track" aria-hidden><i style={{ width: `${Math.max(b.value > 0 ? 1 : 0, Math.min(100, (b.value / top) * 100))}%`, background: b.color ?? color ?? C[0], ["--i" as string]: i } as React.CSSProperties} /></span>
            <span className="ct-bl-value">{b.text ?? format(b.value)}</span>
          </>
        );
        return <li key={b.key}>{b.href ? <Link prefetch={false} href={b.href} className="ct-bl-row is-link" style={cols}>{inner}</Link> : <div className="ct-bl-row" style={cols}>{inner}</div>}</li>;
      })}
    </ul>
  );
}

// ------------------------------------------------------------------ Donut
// Parts of a whole as a ring with a legend of value and percent; `center` puts a figure in the hole.
export type Slice = { key: string; label: string; value: number; text?: string; color?: string };
export function Donut({ parts, label, center, size = 136, stroke = 18, format = n0, empty = "No data yet" }: {
  parts: Slice[]; label: string; center?: { value: string; label?: string }; size?: number; stroke?: number;
  format?: (n: number) => string; empty?: string;
}) {
  const total = parts.reduce((a, p) => a + Math.max(0, p.value), 0);
  if (total <= 0) return <ChartEmpty text={empty} kind="donut" />;
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, gap = parts.filter((p) => p.value > 0).length > 1 ? 2 : 0;
  const lens = parts.map((p) => (Math.max(0, p.value) / total) * c);
  const arcs = parts.map((p, i) => ({
    key: p.key, color: p.color ?? shade(C[0], i), dash: `${Math.max(0, lens[i] - gap)} ${c}`, len: lens[i],
    offset: -lens.slice(0, i).reduce((a, b) => a + b, 0),
  }));
  const aria = `${label}: ${parts.map((p) => `${p.label} ${p.text ?? format(p.value)} (${pctText((p.value / total) * 100)})`).join("; ")}`;
  return (
    <figure className="ct-chart ct-donut" role="img" aria-label={aria}>
      <span className="relative shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden style={{ transform: "rotate(-90deg)" }}>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#eceeed" strokeWidth={stroke} />
          {arcs.map((a) => a.len > 0 && (
            <circle key={a.key} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={a.color} strokeWidth={stroke} strokeDasharray={a.dash} strokeDashoffset={a.offset} />
          ))}
        </svg>
        {center && (
          <span className="ct-donut-center" aria-hidden>
            <span className="ct-fig text-[20px]">{center.value}</span>
            {center.label && <span className="ct-meta">{center.label}</span>}
          </span>
        )}
      </span>
      <Legend rows items={parts.map((p, i) => ({ label: p.label, color: p.color ?? shade(C[0], i), text: p.text ?? format(p.value), pct: pctText((p.value / total) * 100) }))} />
    </figure>
  );
}

// ------------------------------------------------------------------ StackBar
// One 100% bar split into parts, with a legend of value and percent under it.
export function StackBar({ parts, label, format = n0, height = 12, empty = "No data yet" }: {
  parts: Slice[]; label: string; format?: (n: number) => string; height?: number; empty?: string;
}) {
  const total = parts.reduce((a, p) => a + Math.max(0, p.value), 0);
  if (total <= 0) return <ChartEmpty text={empty} kind="bars" height={40} />;
  const aria = `${label}: ${parts.map((p) => `${p.label} ${p.text ?? format(p.value)} (${pctText((p.value / total) * 100)})`).join("; ")}`;
  return (
    <figure className="ct-chart" role="img" aria-label={aria}>
      <div className="ct-stackbar" style={{ height }} aria-hidden>
        {parts.map((p, i) => p.value > 0 && (
          <i key={p.key} style={{ width: `${(p.value / total) * 100}%`, background: p.color ?? shade(C[0], i) }} title={`${p.label} ${p.text ?? format(p.value)}`} />
        ))}
      </div>
      <Legend items={parts.map((p, i) => ({ label: p.label, color: p.color ?? shade(C[0], i), text: p.text ?? format(p.value), pct: pctText((p.value / total) * 100) }))} />
    </figure>
  );
}

// Legend: a dot, the name, the value in bold and the share in grey. `rows` stacks it (beside a donut).
function Legend({ items, rows }: { items: { label: string; color: string; text: string; pct?: string }[]; rows?: boolean }) {
  return (
    <div className={rows ? "ct-legend is-rows" : "ct-legend"} aria-hidden>
      {items.map((it) => (
        <span key={it.label}>
          <i className="ct-dot" style={{ background: it.color }} />
          <span className="ct-legend-name">{it.label}</span>
          <strong>{it.text}</strong>
          {it.pct && <span className="ct-legend-pct">{it.pct}</span>}
        </span>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ pixel visuals (owner, 4 Dec)
// Pixel bars: each row is a strip of small squares filled up to its value, shading from light to dark in ONE
// colour, so the strongest rows read darkest. Empty squares stay a pale grey. Same rows API as BarList.
export function PixelBars({ items, label, max, cells = 16, format = n0, color = C[0], empty = "No data yet" }: {
  items: BarItem[]; label: string; max?: number; cells?: number; format?: (n: number) => string; color?: string; empty?: string;
}) {
  const top = max ?? Math.max(...items.map((b) => b.value), 0);
  if (!items.length || top <= 0) return <ChartEmpty text={empty} kind="bars" height={items.length ? items.length * 26 : 140} />;
  const aria = `${label}: ${items.map((b) => `${b.label} ${b.text ?? format(b.value)}`).join("; ")}`;
  return (
    <figure className="ct-chart ct-pixbars" role="img" aria-label={aria}>
      {items.map((b) => {
        const on = Math.round((Math.max(0, Math.min(top, b.value)) / top) * cells);
        const hue = b.color ?? color;
        const row = (
          <>
            <span className="ct-pix-label">{b.label}</span>
            <span className="ct-pix-cells" aria-hidden>
              {Array.from({ length: cells }, (_, i) => (
                <i key={i} style={i < on ? { background: `color-mix(in srgb, ${hue} ${Math.round(28 + (72 * (i + 1)) / Math.max(1, on))}%, white)` } : undefined} />
              ))}
            </span>
            <span className="ct-pix-value">{b.text ?? format(b.value)}</span>
          </>
        );
        return b.href
          ? <Link prefetch={false} key={b.key} href={b.href} className="ct-pix-row is-link" title={b.note}>{row}</Link>
          : <div key={b.key} className="ct-pix-row" title={b.note}>{row}</div>;
      })}
    </figure>
  );
}

// Pixel grid: one square per thing (sections marked, students present...). `done` squares dark, the rest pale.
export function PixelGrid({ done, total, label, color = C[0], cols = 12 }: { done: number; total: number; label: string; color?: string; cols?: number }) {
  const n = Math.max(0, Math.min(total, 200));
  return (
    <figure className="ct-chart ct-pixgrid" role="img" aria-label={`${label}: ${done} of ${total}`} style={{ gridTemplateColumns: `repeat(${cols}, 14px)` }}>
      {Array.from({ length: n }, (_, i) => <i key={i} style={i < done ? { background: color } : undefined} />)}
    </figure>
  );
}

// ------------------------------------------------------------------ speedometer (owner, 4 Dec: a bolder meter)
// A half-circle meter: a thick arc running red to green, a needle at the value, a white tick at the institution's
// minimum, and the % in the middle. Readable at a glance: is the class in the safe zone?
export function Speedometer({ pct, minimum = 75, label, size = 220 }: { pct: number; minimum?: number; label: string; size?: number }) {
  const p = Math.max(0, Math.min(100, pct));
  const w = size, h = size * 0.62, cx = w / 2, cy = size * 0.54, r = size * 0.4, sw = size * 0.085;
  const pt = (v: number, rr = r) => { const a = Math.PI * (1 - v / 100); return [cx + rr * Math.cos(a), cy - rr * Math.sin(a)]; };
  const arc = (a: number, b: number) => { const [x1, y1] = pt(a), [x2, y2] = pt(b); return `M ${x1} ${y1} A ${r} ${r} 0 0 1 ${x2} ${y2}`; };
  const [nx, ny] = pt(p, r - sw * 1.1); // the needle stays inside the arc
  const [m1x, m1y] = pt(minimum, r - sw / 2 - 2), [m2x, m2y] = pt(minimum, r + sw / 2 + 2);
  const id = `spd-${Math.round(p * 10)}-${size}`;
  const ok = p >= minimum;
  return (
    <figure className="ct-speedo" role="img" aria-label={`${label}: ${Math.round(p)}%, minimum ${minimum}%`} style={{ width: w }}>
      <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden>
        <defs>
          {/* one colour fading light to deep (owner, 4 Dec): green at or above the minimum, red below it */}
          <linearGradient id={id} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0%" stopColor={ok ? "#1f9d55" : "#d93025"} stopOpacity="0.18" />
            <stop offset="100%" stopColor={ok ? "#1f9d55" : "#d93025"} stopOpacity="1" />
          </linearGradient>
        </defs>
        <path d={arc(0, 100)} fill="none" stroke="#eef0f1" strokeWidth={sw} strokeLinecap="round" />
        {p > 0 && <path d={arc(0, Math.max(0.5, p))} fill="none" stroke={`url(#${id})`} strokeWidth={sw} strokeLinecap="round" />}
        <line x1={m1x} y1={m1y} x2={m2x} y2={m2y} stroke="#1b1d1c" strokeOpacity="0.55" strokeWidth="2.5" strokeLinecap="round" />
        <g className="ct-speedo-needle" style={{ transformOrigin: `${cx}px ${cy}px` }}>
          <line x1={cx} y1={cy} x2={nx} y2={ny} stroke="#1b1d1c" strokeWidth="4" strokeLinecap="round" />
        </g>
        <circle cx={cx} cy={cy} r={sw * 0.55} fill="#1b1d1c" /><circle cx={cx} cy={cy} r={sw * 0.22} fill="#fff" />
      </svg>
      <figcaption>
        <span className="ct-speedo-val" style={{ color: ok ? "var(--ct-present)" : "var(--ct-absent)" }}>{Math.round(p)}%</span>
        <span className="ct-speedo-min">Minimum {minimum}%</span>
      </figcaption>
    </figure>
  );
}
