// CampusTwin report charts: a line over time, columns, a ranked bar list and one bar for the parts of a whole. No circles:
// Donut and Speedometer kept their names and draw a figure with a bar. Dependency-free, server and client safe, drawn in
// code. Each names its data for screen readers and shows values on hover with CSS only. Styles: ct.css "charts", kit.css.
// Colour is blue: one series in the middle blue, two or more in dark, middle and light; red only for what is under a minimum.
import { useId } from "react";
import Link from "@/components/ui/hover-link";
import { Bar } from "./marks";

/** k-th part of a whole. On the dashboard: dark, middle, light, lighter (kit.css); on paper, shades of one hue. */
export const shade = (color: string, k: number) => {
  const i = Math.min(k, 3);
  const mix = [color, `color-mix(in srgb, ${color} 62%, white)`, `color-mix(in srgb, ${color} 38%, white)`, `color-mix(in srgb, ${color} 22%, white)`][i];
  return color === C[0] ? `var(--k-part${i}, ${mix})` : mix;
};
const C = ["var(--ct-c1)", "var(--ct-c2)", "var(--ct-c3)", "var(--ct-c4)", "var(--ct-c5)", "var(--ct-c6)", "var(--ct-c7)", "var(--ct-c8)", "var(--ct-c9)", "var(--ct-c10)"] as const;
/** The approved fade: the full colour where the value is, softening towards the base. to: "top" a column, "right" a bar.
 *  `soft` is for the parts of one bar, which must stay apart from each other. */
export const fade = (color: string, to: "top" | "right" = "right", soft = false) => `linear-gradient(to ${to}, color-mix(in srgb, ${color} ${soft ? 80 : 58}%, white), ${color})`;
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
// a smooth line that never rises above or dips below the real points (monotone)
function curve(p: [number, number][]): string {
  const n = p.length, r = (v: number) => Math.round(v * 100) / 100;
  if (n < 3) return p.map((q, i) => `${i ? "L" : "M"}${r(q[0])} ${r(q[1])}`).join(" ");
  const d = p.slice(1).map((q, i) => (q[1] - p[i][1]) / (q[0] - p[i][0]));
  const m = p.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])));
  return `M${r(p[0][0])} ${r(p[0][1])}` + p.slice(1).map((q, i) => {
    const h = (q[0] - p[i][0]) / 3;
    return `C${r(p[i][0] + h)} ${r(p[i][1] + m[i] * h)} ${r(q[0] - h)} ${r(q[1] - m[i + 1] * h)} ${r(q[0])} ${r(q[1])}`;
  }).join("");
}
export type TrendPoint = { label: string; value: number; tip?: string };
// limit: a minimum (or a target) drawn across it as a dashed line, with its words ("75% minimum" unless `says` is given).
export function AreaTrend({ points, label, format = n0, min, max, cap, limit, says, height = 180, color = C[0], empty = "No data yet" }: {
  points: TrendPoint[]; label: string; format?: (n: number) => string; min?: number; max?: number; cap?: number; limit?: number; says?: string;
  height?: number; color?: string; empty?: string;
}) {
  const id = `at${useId().replace(/[^\w-]/g, "")}`;
  if (!points.length) return <ChartEmpty text={empty} kind="trend" height={height} />;
  const s = scale(limit == null ? points.map((p) => p.value) : [...points.map((p) => p.value), limit], { min, max, cap });
  const limitText = limit == null ? "" : says ?? `${format(limit)} minimum`;
  const n = points.length;
  const x = (i: number) => ((i + 0.5) / n) * 100;
  const y = (v: number) => 100 - Math.max(0, Math.min(100, s.y(v)));
  const line = curve(points.map((p, i) => [x(i), y(p.value)]));
  const area = `${line} L${x(n - 1).toFixed(2)} 100 L${x(0).toFixed(2)} 100 Z`;
  const last = points[n - 1];
  const marks = n > 2 ? [0, Math.floor((n - 1) / 2), n - 1] : points.map((_, i) => i);
  const aria = `${label}: ${n} points from ${points[0].label} to ${last.label}; latest ${format(last.value)}; lowest ${format(Math.min(...points.map((p) => p.value)))}, highest ${format(Math.max(...points.map((p) => p.value)))}${limitText ? `; ${limitText}` : ""}`;
  return (
    <figure className="ct-chart" role="img" aria-label={aria} style={{ ["--c" as string]: color } as React.CSSProperties}>
      <div className="ct-plotwrap">
        <div className="ct-yaxis" aria-hidden style={axisW(s.ticks.map(format))}>{s.ticks.map((t, i) => <span key={i} style={{ bottom: `${s.y(t)}%` }}>{format(t)}</span>)}</div>
        <div className="ct-plot" style={{ minHeight: height }}>
          {s.ticks.map((t, i) => <i key={i} className="ct-grid" style={{ bottom: `${s.y(t)}%` }} aria-hidden />)}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={color} stopOpacity={0.34} /><stop offset=".35" stopColor={color} stopOpacity={0.14} /><stop offset=".85" stopColor={color} stopOpacity={0} />
            </linearGradient></defs>
            <path d={area} fill={`url(#${id})`} />
            <path d={line} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
          </svg>
          {limit != null && limit >= s.lo && limit <= s.hi && <i className="ct-limit" style={{ bottom: `${s.y(limit)}%` }} aria-hidden><b>{limitText}</b></i>}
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
        <div className="ct-xaxis" aria-hidden data-long={longNames(marks.map((i) => points[i].label)) ? "" : undefined}>
          {marks.map((i) => <span key={i} style={{ left: `${x(i)}%` }} className={i === 0 && n > 2 ? "is-first" : i === n - 1 && n > 2 ? "is-last" : ""}>{points[i].label}</span>)}
        </div>
      </div>
    </figure>
  );
}

// ------------------------------------------------------------------ Columns
// Vertical bars with their label underneath. `parts` + `series` stack a column (girls and boys); `highlight`
// draws one column solid and the rest in a tint. `values` prints each total above its column (few columns only).
/** names too long to stand side by side under the bars of a phone-wide chart */
const longNames = (l: string[]) => { const most = Math.max(0, ...l.map((x) => x.length)); return most > 5 && !l.includes("") && most * 5.5 > 262 / l.length - 6; };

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
        <div className="ct-plot" style={{ minHeight: height }}>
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
                      <i key={k} style={(() => { const deep = series ? series[k]?.color ?? shade(C[0], k) : color ?? C[0]; return { display: p > 0 ? undefined : "none", flexGrow: p / sum, background: fade(solid ? deep : `color-mix(in srgb, ${deep} 35%, white)`, "top", !!series) }; })()}></i>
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
        <div className="ct-collabels" aria-hidden data-long={longNames(items.map((c) => String(c.label ?? ""))) ? "" : undefined}>{items.map((c) => <span key={c.key}>{c.label}</span>)}</div>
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
  // A long list (100+ sections) never runs down the page (owner, 26 Dec 2026): the first rows show, the rest open with
  // "Show all" (a native details element, so it works without JavaScript). An explicit `limit` cuts the list as before.
  const shown = limit ? items.slice(0, limit) : items;
  if (!shown.length || shown.every((b) => !b.value)) return <ChartEmpty text={empty} kind="bars" height={110} />;
  const FIRST = 10;
  const head = shown.length > FIRST + 2 ? shown.slice(0, FIRST) : shown;
  const rest = shown.length > FIRST + 2 ? shown.slice(FIRST) : [];
  const top = max ?? Math.max(...shown.map((b) => b.value), 1);
  // one label and one value column for every row, so the bars line up (about 7.5px a character at 14px)
  const cols = {
    gridTemplateColumns: `minmax(0, ${Math.min(190, Math.max(32, Math.max(...shown.map((b) => b.label.length)) * 8.4 + 4))}px) minmax(40px, 1fr) ${Math.max(36, Math.max(...shown.map((b) => (b.text ?? format(b.value)).length)) * 8.5)}px`,
  };
  const row = (b: BarItem, i: number) => {
        const inner = (
          <>
            <span className="ct-bl-label" title={b.note ?? b.label}>{b.label}</span>
            <span className="ct-bl-track" aria-hidden><i style={{ width: `${Math.max(b.value > 0 ? 1 : 0, Math.min(100, (b.value / top) * 100))}%`, background: fade(b.color ?? color ?? C[0]), ["--i" as string]: i } as React.CSSProperties} /></span>
            <span className="ct-bl-value">{b.text ?? format(b.value)}</span>
          </>
        );
        return <li key={b.key}>{b.href ? <Link prefetch={false} href={b.href} className="ct-bl-row is-link" style={cols}>{inner}</Link> : <div className="ct-bl-row" style={cols}>{inner}</div>}</li>;
  };
  return (
    <div>
      <ul className="ct-barlist" aria-label={`${label}: ${shown.map((b) => `${b.label} ${b.text ?? format(b.value)}`).join("; ")}`}>
        {head.map(row)}
      </ul>
      {rest.length > 0 && (
        <details className="ct-bl-more">
          <summary>Show all</summary>
          <ul className="ct-barlist">{rest.map((b, i) => row(b, i + FIRST))}</ul>
        </details>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Donut
// Parts of a whole: `center` as the large figure, one bar split into the parts, and a list. `size` and `stroke` are no longer used.
export type Slice = { key: string; label: string; value: number; text?: string; color?: string };
export function Donut({ parts, label, center, format = n0, empty = "No data yet" }: {
  parts: Slice[]; label: string; center?: { value: string; label?: string }; size?: number; stroke?: number;
  format?: (n: number) => string; empty?: string;
}) {
  const total = parts.reduce((a, p) => a + Math.max(0, p.value), 0);
  if (total <= 0) return <ChartEmpty text={empty} kind="bars" height={90} />;
  const color = (p: Slice, i: number) => p.color ?? shade(C[0], i);
  const aria = `${label}: ${parts.map((p) => `${p.label} ${p.text ?? format(p.value)} (${pctText((p.value / total) * 100)})`).join("; ")}`;
  return (
    <figure className="ct-chart kc-whole" role="img" aria-label={aria}>
      {center && <b aria-hidden>{center.value}{center.label && <small>{center.label}</small>}</b>}
      <div className="ct-stackbar" style={{ height: 22 }} aria-hidden>
        {parts.map((p, i) => p.value > 0 && <i key={p.key} style={{ width: `${(p.value / total) * 100}%`, background: fade(color(p, i), "right", true) }} title={`${p.label} ${p.text ?? format(p.value)}`} />)}
      </div>
      <Legend rows items={parts.map((p, i) => ({ label: p.label, color: color(p, i), text: p.text ?? format(p.value), pct: pctText((p.value / total) * 100) }))} />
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
          <i key={p.key} style={{ width: `${(p.value / total) * 100}%`, background: fade(p.color ?? shade(C[0], i), "right", true) }} title={`${p.label} ${p.text ?? format(p.value)}`} />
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

// ------------------------------------------------------------------ older names, now drawn as bars
export function PixelBars({ items, label, max, format, color, empty }: {
  items: BarItem[]; label: string; max?: number; cells?: number; format?: (n: number) => string; color?: string; empty?: string;
}) {
  return <BarList items={items} label={label} max={max} format={format} color={color} empty={empty} />;
}
/** done of total (sections marked, students present) as one bar. */
export function PixelGrid({ done, total, label }: { done: number; total: number; label: string; color?: string; cols?: number }) {
  return <Bar pct={total > 0 ? (done / total) * 100 : 0} label={`${label}: ${done} of ${total}`} />;
}
/** A share against the institution's minimum: the figure, a bar with a line at the minimum; red when it is under. */
export function Speedometer({ pct, minimum = 75, label, size = 220 }: { pct: number; minimum?: number; label: string; size?: number }) {
  const p = Math.max(0, Math.min(100, pct)), under = p < minimum;
  return (
    <figure className="kc-whole" style={{ maxWidth: size }}>
      <b className={under ? "text-down" : undefined}>{Math.round(p)}%<small className="text-ink-900">Minimum {minimum}%</small></b>
      <Bar pct={p} mark={minimum} bad={under} label={`${label}: ${Math.round(p)}%, minimum ${minimum}%`} />
    </figure>
  );
}
