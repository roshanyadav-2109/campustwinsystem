import Link from "next/link";
import type { HostelScope } from "@/lib/hostel/data";
import { HOSTEL_KIND } from "@/lib/hostel/data";

// Hostel page frame: which hostel (and block), and the hostel's sections. Links keep ?h= and ?b=.
const SECTIONS = [
  ["", "Overview"], ["/rooms", "Rooms and beds"], ["/passes", "Passes"], ["/roll", "Roll call"], ["/desk", "Desk"], ["/complaints", "Complaints"], ["/booking", "Booking"],
] as const;

export function HostelFrame({ s, at }: { s: HostelScope; at: (typeof SECTIONS)[number][0] }) {
  if (!s.hostel) return null;
  const base = (h: number, b?: number | null) => `?h=${h}${b ? `&b=${b}` : ""}`;
  return (
    <div className="mb-4 space-y-3">
      {(s.hostels.length > 1 || s.blocks.length > 0) && (
        <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
          {s.hostels.map((h) => (
            <Link key={h.hostel_id} href={`/hostel${at}${base(h.hostel_id)}`}
              className={`rounded-md border px-2.5 py-1 ${h.hostel_id === s.hostel!.hostel_id ? "border-cx-text bg-cx-text text-white" : "border-cx-line-strong bg-cx-card text-cx-text-2 hover:bg-cx-raised"}`}>
              {h.name} <span className="opacity-70">· {HOSTEL_KIND[h.kind] ?? h.kind}</span>
            </Link>
          ))}
          {s.blocks.length > 0 && <span className="mx-1 text-cx-faint">|</span>}
          {s.hostel.my_level !== "block" && s.blocks.length > 0 && (
            <Link href={`/hostel${at}${base(s.hostel.hostel_id)}`} className={`rounded-md px-2 py-1 ${!s.block ? "bg-cx-raised font-medium text-cx-text" : "text-cx-text-2 hover:text-cx-text"}`}>Whole hostel</Link>
          )}
          {s.blocks.filter((b) => b.mine).map((b) => (
            <Link key={b.unit_id} href={`/hostel${at}${base(s.hostel!.hostel_id, b.unit_id)}`}
              className={`rounded-md px-2 py-1 ${s.block === b.unit_id ? "bg-cx-raised font-medium text-cx-text" : "text-cx-text-2 hover:text-cx-text"}`}>{b.name}</Link>
          ))}
        </div>
      )}
      <nav className="flex gap-1 overflow-x-auto border-b border-cx-line" aria-label="Hostel sections">
        {SECTIONS.map(([href, label]) => (
          <Link key={href} href={`/hostel${href}${s.qs}`} aria-current={href === at ? "page" : undefined}
            className={`-mb-px shrink-0 border-b-2 px-3 py-2 text-[13.5px] ${href === at ? "border-cx-text font-medium text-cx-text" : "border-transparent text-cx-text-2 hover:text-cx-text"}`}>{label}</Link>
        ))}
      </nav>
    </div>
  );
}

export function NoHostel() {
  return <p className="rounded-[10px] border border-cx-line bg-cx-card px-5 py-10 text-center text-[13.5px] text-cx-muted">No hostel is assigned to you yet. The office or the hostel head adds you to a hostel or block under Units.</p>;
}

export function Hidden({ name, value }: { name: string; value: string | number | null | undefined }) {
  return value === null || value === undefined ? null : <input type="hidden" name={name} value={String(value)} />;
}
