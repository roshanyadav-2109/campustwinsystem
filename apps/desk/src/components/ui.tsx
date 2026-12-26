// Server-safe building blocks, in the Eternity console style.
import Link from "next/link";

export const inputBase =
  "rounded-md border border-cx-line-strong bg-cx-card px-2.5 py-1.5 text-[13.5px] text-cx-text outline-none transition-colors placeholder:text-cx-faint focus:border-cx-text focus:ring-1 focus:ring-cx-text disabled:bg-cx-raised";
// Full-width field for forms; inline filters use inputBase with their own width.
export const inputCls = "w-full " + inputBase;
export const labelCls = "mb-1 block text-[12.5px] font-medium text-cx-text-2";
export const btnPrimary =
  "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[10px] bg-[linear-gradient(180deg,#4a4d54_0%,#25272c_48%,#141518_100%)] px-3.5 text-[13px] font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28),inset_0_-1px_0_rgba(0,0,0,0.4),0_1px_2px_rgba(0,0,0,0.25)] transition-[filter,transform] hover:brightness-125 active:scale-[0.98] disabled:opacity-50";
export const btnGhost =
  "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[10px] border border-cx-line-strong bg-cx-card px-3.5 text-[13px] font-medium text-cx-text transition-colors hover:bg-cx-raised disabled:opacity-50";
export const btnDanger =
  "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[10px] border border-cx-line-strong bg-cx-card px-3.5 text-[13px] font-medium text-cx-bad transition-colors hover:bg-cx-raised disabled:opacity-50";
export const linkCls = "font-medium text-cx-link hover:underline";
// Destructive action in a list: quiet until hovered, so rows are not a wall of red.
export const btnQuiet = "text-[13px] text-cx-muted underline-offset-2 transition-colors hover:text-cx-bad hover:underline disabled:opacity-50";

export function Dot({ tone }: { tone: "ok" | "warn" | "bad" | "off" }) {
  const c = { ok: "bg-cx-ok", warn: "bg-cx-warn", bad: "bg-cx-bad", off: "bg-cx-faint" }[tone];
  return <span aria-hidden className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${c}`} />;
}

export function Status({ tone, children }: { tone: "ok" | "warn" | "bad" | "off"; children: React.ReactNode }) {
  return <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] text-cx-text-2"><Dot tone={tone} />{children}</span>;
}

// The menu and the top bar already say where you are, so a menu page shows no title (owner, 25 Dec 2026): it stays for screen
// readers, and only the page's own words and buttons show. `show`: a page with a name of its own (a request, a file).
// `back`: a page inside an area, with the way back; its title always shows.
export function PageHeader({ title, sub, children, show, back }: { title: string; sub?: React.ReactNode; children?: React.ReactNode; show?: boolean; back?: { href: string; label: string } }) {
  const seen = show || !!back;
  if (!seen && !sub && !children) return <h1 className="sr-only">{title}</h1>;
  return (
    <div className={`mb-4 flex flex-wrap ${seen ? "items-end" : "items-center"} justify-between gap-3`}>
      <div className="min-w-0">
        {back && <Link href={back.href} className="text-[13px] text-cx-muted hover:text-cx-text hover:underline print:hidden">{back.label}</Link>}
        <h1 className={seen ? "text-[22px] font-semibold leading-8 text-cx-text [overflow-wrap:anywhere]" : "sr-only"}>{title}</h1>
        {sub && <div className={`${seen ? "mt-0.5 " : ""}text-[13px] text-cx-muted`}>{sub}</div>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function Section({ title, desc, right, children, flush }: { title?: string; desc?: React.ReactNode; right?: React.ReactNode; children: React.ReactNode; flush?: boolean }) {
  // a list or table: its title stands on the page and only the list has a line around it (owner, 25 Dec 2026)
  const head = (title || right) && (
    <div className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 ${flush ? "mb-3" : "mb-4"}`}>
      <div className="min-w-0">
        {title && <h2 className="text-[16px] font-semibold leading-6 text-cx-text">{title}</h2>}
        {desc && <p className="mt-0.5 max-w-3xl text-[13px] text-cx-muted">{desc}</p>}
      </div>
      {right && <div className="flex shrink-0 items-center gap-2">{right}</div>}
    </div>
  );
  if (flush) return <section className="min-w-0">{head}<div className="cx-box overflow-hidden rounded-[8px] border border-cx-line bg-cx-card">{children}</div></section>;
  return <section className="cx-box overflow-hidden rounded-[8px] border border-cx-line bg-cx-card p-5">{head}{children}</section>;
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="px-5 py-5 text-[13.5px] text-cx-muted">{children}</p>;
}

// `href`: the tile opens the list behind the number.
export function Kpi({ label, value, sub, href }: { label: string; value: string | number; sub?: string; href?: string }) {
  const inner = (
    <>
      <p className="text-[12.5px] text-cx-muted">{label}</p>
      <p className="mt-1 text-[24px] font-semibold leading-8 tabular-nums text-cx-text">{value}</p>
      {sub && <p className="text-[12px] text-cx-faint">{sub}</p>}
    </>
  );
  return href ? <Link href={href} className="block bg-cx-card px-5 py-4 transition-colors hover:bg-cx-raised">{inner}</Link> : <div className="bg-cx-card px-5 py-4">{inner}</div>;
}
export const kpiStrip =
  "mb-4 grid gap-px overflow-hidden rounded-lg border border-cx-line bg-cx-line [grid-template-columns:repeat(auto-fit,minmax(160px,1fr))]";

// Plain table: header row, hairline rows, first and last cells padded to the card edge.
// `cards`: on phones the rows become stacked cards (no header row, no sideways scroll); the rows style their own cells.
export function Table({ head, children, cards }: { head: { label: string; right?: boolean }[]; children: React.ReactNode; cards?: boolean }) {
  return (
    <div className={cards ? "sm:overflow-x-auto" : "overflow-x-auto"}>
      <table className={`w-full text-[13.5px] ${cards ? "max-sm:block" : ""}`}>
        <thead className={cards ? "max-sm:hidden" : ""}>
          <tr className="border-b border-cx-line text-left">
            {head.map((h) => (
              <th key={h.label} scope="col" className={`whitespace-nowrap px-3 py-2.5 text-[12.5px] font-medium text-cx-muted first:pl-5 last:pr-5 ${h.right ? "text-right" : ""}`}>{h.label}</th>
            ))}
          </tr>
        </thead>
        <tbody className={`divide-y divide-cx-line ${cards ? "max-sm:block" : ""}`}>{children}</tbody>
      </table>
    </div>
  );
}
export const td = "px-3 py-2.5 align-middle text-cx-text-2 first:pl-5 last:pr-5";
