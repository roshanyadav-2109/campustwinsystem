// Server-safe building blocks of Eternity HR (redesign, 28 Dec 2026): white, thin grey edges, corners only slightly round.
import { Face } from "@/components/who";
import { Icon } from "@/components/icons";
import { Pic } from "@/components/pic";
import type { PicName } from "@/lib/pictures";

export const inputBase =
  "edge h-9 rounded-md bg-cx-card px-3 text-[13.5px] text-cx-text outline-none transition-colors placeholder:text-cx-faint focus:ring-2 focus:ring-cx-main/40 disabled:bg-cx-raised [textarea&]:h-auto [textarea&]:py-2";
// Full-width field for forms; inline filters use inputBase with their own width.
export const inputCls = "w-full " + inputBase;
export const labelCls = "mb-1.5 block text-[13px] font-medium text-cx-text";
const btn = "inline-flex h-9 shrink-0 cursor-pointer list-none items-center justify-center gap-2 whitespace-nowrap rounded-md px-3.5 text-[13px] font-medium transition-colors disabled:opacity-50 ";
export const btnPrimary = btn + "btn-fade text-white";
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
  ok: "bg-[#e1f8ec]", warn: "bg-[#fff0df]", bad: "bg-[#ffe9ed]", off: "bg-[#eff1f5]", info: "bg-[#e9eefe]", violet: "bg-[#f0e8fe]",
};
/** A label: the words are always black (owner, 28 Dec 2026), only the soft ground changes. Good has a tick and bad a cross, so colour is never the only sign. */
export function Chip({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <span className={`inline-flex h-[26px] items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[12.5px] font-medium text-cx-text ${TONE[tone]}`}>
      {(tone === "ok" || tone === "bad") && <Icon name={tone === "ok" ? "check" : "x"} className={tone === "ok" ? "text-[#0f7f50]" : "text-[#c1223f]"} size={11} />}
      {children}
    </span>
  );
}
export function Status({ tone, children }: { tone: "ok" | "warn" | "bad" | "off"; children: React.ReactNode }) {
  return <Chip tone={tone}>{children}</Chip>;
}

/** A sentence about the page, one press away, so the page itself stays free of text. */
export function Info({ children }: { children: React.ReactNode }) {
  return (
    <details className="relative">
      <summary aria-label="About this page" className="flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-md text-cx-text-2 hover:bg-cx-hover [&::-webkit-details-marker]:hidden"><Icon name="info" size={19} /></summary>
      <div className="edge absolute right-0 z-30 mt-1.5 w-[300px] rounded-lg bg-white p-4 text-[13.5px] leading-5 shadow-[0_10px_30px_rgb(20_25_45/0.14)] max-sm:left-0 max-sm:right-auto">{children}</div>
    </details>
  );
}

export function PageHeader({ title, face, sub, back, children }: { /** a page about one person: whose photo stands before the name (null: the default picture) */ face?: number | string | null; show?: boolean; phoneHide?: boolean; title: React.ReactNode; /** a date or a number: at the other end of the title row, NEVER under the title (owner, 28 Dec 2026) */ sub?: React.ReactNode; phoneHideSub?: boolean; back?: { href: string; label: string }; children?: React.ReactNode }) {
  // Only a date or a year may stand in the title row; never an amount, a count or a sentence (owner, 29 Dec 2026). Those open from the small "i".
  const short = typeof sub === "string" && sub.length <= 24 && !/₹|Rs |owe|people|student/i.test(sub);
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        {back && <a href={back.href} aria-label={back.label} title={back.label} className="edge flex h-9 w-9 shrink-0 items-center justify-center rounded-md hover:bg-cx-hover"><Icon name="chevron-left" size={16} /></a>}
        {face !== undefined && <Face id={face} size={44} />}
        <div className="min-w-0">
          <h1 className="truncate text-[20px] font-semibold leading-8 tracking-[-0.02em] text-cx-text sm:text-[24px]">{title}</h1>
        </div>
      </div>
      {(children || sub) && <div className="flex flex-wrap items-center gap-2.5">{short ? <p className="text-[13.5px] text-cx-text-2">{sub}</p> : sub ? <Info>{sub}</Info> : null}{children}</div>}
    </div>
  );
}

export function Section({ title, desc, right, children, flush, className = "" }: { title?: React.ReactNode; desc?: string; phoneHide?: boolean; right?: React.ReactNode; children: React.ReactNode; flush?: boolean; className?: string }) {
  return (
    <section className={`edge min-w-0 rounded-xl bg-cx-card ${flush ? "" : "flex flex-col"} ${className}`}>
      {(title || right) && (
        <div className={`flex min-h-[60px] flex-wrap items-center justify-between gap-3 px-5 pt-4 ${flush ? "pb-2.5" : "pb-1"}`}>
          <div className="min-w-0">
            {title && <h2 className="text-[16px] font-semibold leading-6 tracking-[-0.01em] text-cx-text">{title}</h2>}
            {desc && <p className="text-[13px] text-cx-muted">{desc}</p>}
          </div>
          {right && <div className="flex shrink-0 items-center gap-2.5 text-[13.5px]">{right}</div>}
        </div>
      )}
      {/* a card stretched by its neighbours keeps its content in the middle, or spread over it (.sec-fill), never packed at the top (owner, 29 Dec 2026) */}
      <div className={flush ? (title || right ? "pb-1" : "pb-1 pt-3.5") : "sec-pad flex flex-1 flex-col " + ( title || right ? "px-5 pb-5 pt-1.5" : "p-5")}>{flush ? children : <div className="sec-in min-w-0">{children}</div>}</div>
    </section>
  );
}

export function Empty({ children, action, pic = "search" }: { children: React.ReactNode; action?: React.ReactNode; pic?: PicName }) {
  return (
    <div className="flex flex-col items-center gap-3 px-5 py-14 text-center">
      <Pic name={pic} size={72} />
      <p className="text-[13.5px] text-cx-text-2">{children}</p>
      {action}
    </div>
  );
}

/** One number: its name, the number, and at most one small line; the picture says what it is before it is read. */
export function Kpi({ label, value, sub, pic, href, children }: { label: string; value: React.ReactNode; sub?: React.ReactNode; pic?: PicName; href?: string; children?: React.ReactNode }) {
  const body = (
    <>
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0"><span className="block text-[15px] leading-5 text-cx-text max-sm:text-[14px]">{label}</span><span className="mt-0.5 block text-[23px] font-bold leading-8 tracking-[-0.02em] tabular-nums text-cx-text">{value}</span></span>
        {pic && <Pic name={pic} size={58} className="max-sm:!h-10 max-sm:!w-10" />}
      </span>
      {sub && <span className="mt-0.5 block text-[13px] text-cx-text-2">{sub}</span>}
      {children && <span className="mt-auto block pt-3">{children}</span>}
    </>
  );
  const cls = `edge relative flex min-w-0 flex-col overflow-hidden rounded-xl bg-cx-card ${children ? "" : "justify-center"} px-5 py-4 max-sm:px-3.5`;
  return href ? <a href={href} className={`${cls} transition-colors hover:border-cx-main`}>{body}</a> : <div className={cls}>{body}</div>;
}
/** Every number is its own card with a gap (owner, 28 Dec 2026), never one strip cut by lines. */
export const kpiStrip = "mb-4 grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(210px,1fr))]";

// A list: soft heading band, tall rows, light lines. `hide` drops a column on phones so nothing runs off the side.
export type Head = { label: React.ReactNode; right?: boolean; hide?: boolean; width?: string };
export function Table({ head, children, min }: { head: Head[]; children: React.ReactNode; min?: number }) {
  return (
    <div className="tbl overflow-x-auto px-3 pb-1.5 sm:px-5">
      <table className="w-full text-[13px]" style={min ? { minWidth: min } : undefined}>
        <thead>
          <tr className="bg-[#f6f5fb] text-left">
            {head.map((h, i) => (
              <th key={i} scope="col" style={h.width ? { width: h.width } : undefined} className={`h-10 whitespace-nowrap px-3 text-[12.5px] font-semibold text-cx-text first:rounded-l-md first:pl-4 last:rounded-r-md last:pr-4 ${h.right ? "text-right" : ""} ${h.hide ? "hidden md:table-cell" : ""}`}>{h.label}</th>
            ))}
          </tr>
        </thead>
        <tbody className="text-cx-text divide-y divide-cx-line [&>tr:hover]:bg-[#faf9fe]">{children}</tbody>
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
      <span role="img" aria-label={label ?? `${value} of ${of}`} className="h-[8px] min-w-[60px] flex-1 overflow-hidden rounded-full bg-[#eae5fb]"><span className={`block h-full rounded-full ${p >= 100 ? "bg-[#16a765]" : "bg-cx-main"}`} style={{ width: `${p}%` }} /></span>
      <span className="font-semibold">{value.toLocaleString("en-IN")}<span className="font-normal text-cx-muted">/{of.toLocaleString("en-IN")}</span></span>
    </span>
  );
}

// Line tables (invoice, bill and journal lines): a table on wider screens, one stacked card per line on a phone.
export const lineWrap = "edge rounded-lg sm:overflow-x-auto";
export const lineHead = "max-sm:hidden";
export const lineRow = "max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-3 max-sm:gap-y-2 max-sm:p-3";
export const lineCell = "px-2 py-1.5 max-sm:p-0 max-sm:before:mb-0.5 max-sm:before:block max-sm:before:text-[12px] max-sm:before:text-cx-muted max-sm:before:content-[attr(data-label)]";
