// Server-safe building blocks of Eternity Admissions (redesign, 28 Dec 2026): white, very thin black edges, corners only slightly round.

export const inputBase =
  "edge h-9 rounded-md bg-cx-card px-3 text-[13.5px] text-cx-text outline-none transition-colors placeholder:text-cx-faint focus:ring-2 focus:ring-cx-blue/40 disabled:bg-cx-raised [textarea&]:h-auto [textarea&]:py-2";
// Full-width field for forms; inline filters use inputBase with their own width.
export const inputCls = "w-full " + inputBase;
export const labelCls = "mb-1.5 block text-[13px] font-medium text-cx-text";
const btn = "inline-flex h-9 shrink-0 cursor-pointer list-none items-center justify-center gap-2 whitespace-nowrap rounded-md px-3.5 text-[13px] font-medium transition-colors disabled:opacity-50 ";
export const btnPrimary = btn + "bg-[#1f74dd] text-white hover:bg-[#1763c4]";
export const btnGhost = btn + "edge bg-cx-card text-cx-text hover:bg-cx-hover";
export const btnDanger = btn + "edge bg-cx-card text-cx-bad hover:bg-[#fff1f3]";
export const linkCls = "font-medium text-cx-link hover:underline";
// Destructive action in a list: quiet until hovered, so rows are not a wall of red.
export const btnQuiet = "text-[13px] text-cx-muted underline-offset-2 transition-colors hover:text-cx-bad hover:underline disabled:opacity-50";

export function Dot({ tone }: { tone: "ok" | "warn" | "bad" | "off" }) {
  const c = { ok: "bg-cx-ok", warn: "bg-cx-warn", bad: "bg-cx-bad", off: "bg-cx-faint" }[tone];
  return <span aria-hidden className={`inline-block h-2 w-2 shrink-0 rounded-full ${c}`} />;
}

export type Tone = "ok" | "warn" | "bad" | "off" | "info" | "violet";
const TONE: Record<Tone, string> = {
  ok: "bg-[#e1f8ec] text-[#0f7f50]", warn: "bg-[#fff0df] text-[#a8560a]", bad: "bg-[#ffe9ed] text-[#c1223f]", off: "bg-[#eff1f5] text-[#565c6b]", info: "bg-[#e8f2fe] text-[#1f6fd6]", violet: "bg-[#f0e8fe] text-[#6430d8]",
};
/** A coloured label. Good has a tick and bad a cross, so colour is never the only sign. */
export function Chip({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <span className={`inline-flex h-[26px] items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[12.5px] font-medium ${TONE[tone]}`}>
      {(tone === "ok" || tone === "bad") && <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d={tone === "ok" ? "M2 6.5l2.7 2.600L10 3.4" : "M3 3l6 6M9 3l-6 6"} /></svg>}
      {children}
    </span>
  );
}
export function Status({ tone, children }: { tone: "ok" | "warn" | "bad" | "off"; children: React.ReactNode }) {
  return <Chip tone={tone}>{children}</Chip>;
}

export function PageHeader({ title, sub, back, children }: { title: React.ReactNode; /** only real information (a number, a date), never an explanation */ sub?: React.ReactNode; phoneHideSub?: boolean; back?: { href: string; label: string }; children?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        {back && <a href={back.href} aria-label={back.label} title={back.label} className="edge flex h-9 w-9 shrink-0 items-center justify-center rounded-md hover:bg-cx-hover"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M10 3L5 8l5 5" /></svg></a>}
        <div className="min-w-0">
          <h1 className="truncate text-[20px] font-semibold leading-8 tracking-[-0.02em] text-cx-text sm:text-[24px]">{title}</h1>
          {sub && <p className="text-[13px] text-cx-muted">{sub}</p>}
        </div>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2.5">{children}</div>}
    </div>
  );
}

export function Section({ title, desc, right, children, flush, className = "" }: { title?: React.ReactNode; desc?: string; phoneHideDesc?: boolean; right?: React.ReactNode; children: React.ReactNode; flush?: boolean; className?: string }) {
  return (
    <section className={`edge min-w-0 rounded-xl bg-cx-card ${className}`}>
      {(title || right) && (
        <div className={`flex min-h-[60px] flex-wrap items-center justify-between gap-3 px-5 pt-4 ${flush ? "pb-2.5" : "pb-1"}`}>
          <div className="min-w-0">
            {title && <h2 className="text-[16px] font-semibold leading-6 tracking-[-0.01em] text-cx-text">{title}</h2>}
            {desc && <p className="text-[13px] text-cx-muted">{desc}</p>}
          </div>
          {right && <div className="flex shrink-0 items-center gap-2.5">{right}</div>}
        </div>
      )}
      <div className={flush ? "pb-1" : title || right ? "px-5 pb-5 pt-1.5" : "p-5"}>{children}</div>
    </section>
  );
}

export function Empty({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 px-5 py-14 text-center">
      <svg width="44" height="44" viewBox="0 0 44 44" fill="none" aria-hidden="true"><rect x="7" y="10" width="30" height="25" rx="3" fill="#e9f3fe" /><path d="M7 25h8l3 4h8l3-4h8" stroke="#2784ee" strokeWidth="1.8" strokeLinejoin="round" /><rect x="7" y="10" width="30" height="25" rx="3" stroke="#2784ee" strokeWidth="1.8" /></svg>
      <p className="text-[13.5px] text-cx-text-2">{children}</p>
      {action}
    </div>
  );
}

const KPI_INK = { blue: "#2784ee", red: "#fb4766", green: "#16a765", amber: "#f5a524", violet: "#6d3be8", grey: "#9aa1b0" };
export function Kpi({ label, value, sub, ink = "blue" }: { label: string; value: React.ReactNode; sub?: React.ReactNode; ink?: keyof typeof KPI_INK }) {
  return (
    <div className="min-w-0 bg-cx-card px-5 py-4">
      <p className="flex items-center gap-2 text-[12.5px] text-cx-text-2"><span aria-hidden="true" className="h-[9px] w-[9px] shrink-0 rounded-full" style={{ background: KPI_INK[ink] }} /><span className="truncate">{label}</span></p>
      <p className="mt-1 text-[24px] font-semibold leading-8 tracking-[-0.02em] tabular-nums text-cx-text">{value}</p>
      {sub && <p className="text-[12.5px] text-cx-muted">{sub}</p>}
    </div>
  );
}
export const kpiStrip = "edge mb-4 grid gap-px overflow-hidden rounded-xl bg-cx-line [grid-template-columns:repeat(auto-fit,minmax(150px,1fr))]";

// A list: soft heading band, tall rows, light lines. `hide` drops a column on phones so nothing runs off the side.
export type Head = { label: React.ReactNode; right?: boolean; hide?: boolean; width?: string };
export function Table({ head, children, min }: { head: Head[]; children: React.ReactNode; min?: number }) {
  return (
    <div className="overflow-x-auto px-3 pb-1.5 sm:px-5">
      <table className="w-full text-[13px]" style={min ? { minWidth: min } : undefined}>
        <thead>
          <tr className="bg-[#f4f5fb] text-left">
            {head.map((h, i) => (
              <th key={i} scope="col" style={h.width ? { width: h.width } : undefined} className={`h-10 whitespace-nowrap px-3 text-[12.5px] font-semibold text-cx-text first:rounded-l-md first:pl-4 last:rounded-r-md last:pr-4 ${h.right ? "text-right" : ""} ${h.hide ? "hidden md:table-cell" : ""}`}>{h.label}</th>
            ))}
          </tr>
        </thead>
        <tbody className="text-cx-text divide-y divide-cx-line [&>tr:hover]:bg-[#fafbff]">{children}</tbody>
      </table>
    </div>
  );
}
export const td = "h-[52px] px-3 py-2 align-middle first:pl-4 last:pr-4";
/** the cell of a column with `hide` */
export const tdHide = td + " hidden md:table-cell";

/** Facts about one thing: name on the left, value on the right. */
export function Facts({ rows }: { rows: [React.ReactNode, React.ReactNode][] }) {
  return (
    <dl className="divide-y divide-cx-line text-[13.5px]">
      {rows.map(([k, v], i) => <div key={i} className="flex items-start justify-between gap-5 py-2.5 first:pt-0 last:pb-0"><dt className="shrink-0 text-cx-text-2">{k}</dt><dd className="min-w-0 break-words text-right font-medium text-cx-text">{v}</dd></div>)}
    </dl>
  );
}

/** How far along something is: 3 of 5. */
export function Meter({ value, of, label }: { value: number; of: number; label?: string }) {
  const p = of > 0 ? Math.min(100, Math.round((value / of) * 100)) : 0;
  return (
    <span className="flex items-center gap-3 text-[13px] tabular-nums">
      <span role="img" aria-label={label ?? `${value} of ${of}`} className="h-[8px] min-w-[60px] flex-1 overflow-hidden rounded-full bg-[#dfe9f7]"><span className={`block h-full rounded-full ${p >= 100 ? "bg-[#16a765]" : "bg-cx-blue"}`} style={{ width: `${p}%` }} /></span>
      <span className="font-semibold">{value.toLocaleString("en-IN")}<span className="font-normal text-cx-muted">/{of.toLocaleString("en-IN")}</span></span>
    </span>
  );
}
