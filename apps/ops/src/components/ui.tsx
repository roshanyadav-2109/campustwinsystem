// Server-safe building blocks, in the look of Eternity HR and Finance: white page, grey section blocks, tables without lines.
import { Children, isValidElement } from "react";
import Link from "next/link";
import { Icon } from "@/components/icons";

export const inputBase =
  "rounded-[8px] border border-cx-line-strong bg-white px-2.5 py-1.5 text-[13.5px] text-cx-text outline-none transition-colors placeholder:text-cx-faint focus:border-cx-accent focus:ring-1 focus:ring-cx-accent disabled:bg-cx-raised";
// Full-width field for forms; inline filters use inputBase with their own width.
export const inputCls = "w-full " + inputBase;
export const labelCls = "mb-1 block text-[12.5px] font-medium text-cx-text-2";
// The one main button of a group, in the Operations colour.
export const btnPrimary =
  "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[10px] bg-[linear-gradient(180deg,#0f8799_0%,#0a7384_100%)] px-3.5 text-[13px] font-medium text-white transition-[filter] hover:brightness-110 disabled:opacity-50";
export const btnGhost =
  "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[10px] border border-cx-line-strong bg-white px-3.5 text-[13px] font-medium text-cx-text transition-colors hover:bg-cx-raised disabled:opacity-50";
export const btnDanger =
  "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[10px] border border-cx-line-strong bg-white px-3.5 text-[13px] font-medium text-cx-bad transition-colors hover:bg-cx-raised disabled:opacity-50";
export const linkCls = "font-medium text-cx-link hover:underline";
// Destructive action in a list: quiet until hovered, so rows are not a wall of red.
export const btnQuiet = "text-[13px] text-cx-muted underline-offset-2 transition-colors hover:text-cx-bad hover:underline disabled:opacity-50";
// One choice of a short row (Open, Resolved, All): the chosen one is filled softly in the Operations colour.
export const pick = (on: boolean) =>
  `inline-flex min-h-8 items-center rounded-[8px] px-3 py-1 text-[13px] transition-colors ${on ? "bg-cx-soft font-medium text-cx-accent-deep" : "bg-cx-block text-cx-text-2 hover:bg-cx-hover"}`;

export function Dot({ tone }: { tone: "ok" | "warn" | "bad" | "off" }) {
  const c = { ok: "bg-cx-ok", warn: "bg-cx-warn", bad: "bg-cx-bad", off: "bg-cx-faint" }[tone];
  return <span aria-hidden className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${c}`} />;
}

export function Status({ tone, children }: { tone: "ok" | "warn" | "bad" | "off"; children: React.ReactNode }) {
  return <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] text-cx-text-2"><Dot tone={tone} />{children}</span>;
}

// The menu and the tabs already say which page this is, so the title is for screen readers; `show` puts it on the page (one
// record: a room request, an asset, an order). `sub` is a line the person needs: the day shown, a count, a warning.
export function PageHeader({ title, sub, show, children }: { title: string; sub?: React.ReactNode; show?: boolean; children?: React.ReactNode }) {
  if (!show && !sub && !children) return <h1 className="sr-only">{title}</h1>;
  return (
    <div className={`mb-4 flex flex-wrap justify-between gap-3 ${show ? "items-end" : "items-center"}`}>
      <div className="min-w-0">
        <h1 className={show ? "text-[22px] font-semibold leading-8 text-cx-text [overflow-wrap:anywhere]" : "sr-only"}>{title}</h1>
        {sub && <p className="mt-0.5 max-w-[80ch] text-[13.5px] text-cx-text-2">{sub}</p>}
      </div>
      {children && <div className="ml-auto flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

// A grey block holding one thing. `flush` is for a table or list: the table stands on the white page without a box, a list gets
// the grey block (globals.css, .cx-flush).
export function Section({ title, desc, phone, right, children, flush }: { title?: string; desc?: string; phone?: boolean; right?: React.ReactNode; children: React.ReactNode; flush?: boolean }) {
  const head = title && (
    <div className="cx-head mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold leading-6 text-cx-text">{title}</h2>
        {desc && <p className={`mt-0.5 text-[13px] text-cx-muted ${phone ? "" : "hidden sm:block"}`}>{desc}</p>}
      </div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </div>
  );
  // nothing to show yet: one plain line, never an empty box
  const nothing = Children.toArray(children).every((c) => isValidElement(c) && c.type === Empty);
  if (nothing) return <section className="min-w-0">{head}{children}</section>;
  if (flush) return <section className="cx-flush min-w-0">{head}{children}</section>;
  return <section className="min-w-0 rounded-[14px] bg-cx-block p-5">{head}{children}</section>;
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="cx-empty py-1.5 text-[14px] text-cx-text-2">{children}</p>;
}

// With `href` the whole tile opens the list behind the number.
export function Kpi({ label, value, sub, href }: { label: string; value: string | number; sub?: string; href?: string }) {
  const body = (
    <>
      <p className="text-[13px] text-cx-muted">{label}</p>
      <p className="mt-2 text-[26px] font-semibold leading-8 tracking-[-0.02em] tabular-nums text-cx-text">{value}</p>
      {sub && <p className="mt-1.5 text-[12.5px] text-cx-muted">{sub}</p>}
    </>
  );
  return href
    ? <Link href={href} className="block rounded-[14px] bg-cx-block p-5 transition-colors hover:bg-cx-hover">{body}</Link>
    : <div className="rounded-[14px] bg-cx-block p-5">{body}</div>;
}
export const kpiStrip = "mb-4 grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(160px,42%),1fr))]";

// Plain table: a grey heading row, no lines, everything starts at the left. (`right` is kept so a page may still mark its figures.)
export function Table({ head, children }: { head: { label: string; right?: boolean }[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13.5px]">
        <thead>
          <tr>
            {head.map((h, i) => <th key={h.label || i} scope="col" className="whitespace-nowrap px-3 py-2.5 text-[12.5px] font-medium text-cx-text-2 first:pl-4 last:pr-4">{h.label}</th>)}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
export const td = "px-3 py-2.5 align-middle text-cx-text-2 first:pl-4 last:pr-4";

/** A choice between the places a person works in (hostel, mess, branch, store, gate): one white button with a list. */
export function PickMenu({ label, value, items }: { label: string; value: string; items: { href: string; label: string; on: boolean }[] }) {
  return (
    <details key={value} className="relative">
      <summary aria-label={`${label}: ${value}`} className="inline-flex h-9 max-w-full cursor-pointer list-none items-center gap-1.5 rounded-[10px] border border-cx-line-strong bg-white px-3 text-[13px] hover:bg-cx-raised [&::-webkit-details-marker]:hidden">
        <span className="text-cx-muted">{label}</span><span className="truncate font-medium text-cx-text">{value}</span><Icon name="chevron-down" size={14} className="shrink-0" />
      </summary>
      <div className="absolute left-0 z-20 mt-1 max-h-[60vh] w-64 overflow-y-auto rounded-[10px] border border-cx-line bg-white py-1 shadow-[0_12px_32px_rgba(0,0,0,0.12)]">
        {items.map((i) => (
          <Link key={i.href} href={i.href} aria-current={i.on ? "true" : undefined} className={`block px-3 py-2 text-[13.5px] hover:bg-cx-raised ${i.on ? "font-medium text-cx-accent" : "text-cx-text"}`}>{i.label}</Link>
        ))}
      </div>
    </details>
  );
}
