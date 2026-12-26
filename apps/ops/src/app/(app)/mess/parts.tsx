import Link from "next/link";
import type { MessScope } from "@/lib/mess/data";

// Mess page frame: which mess, and its sections. Links keep ?m=.
const SECTIONS = [
  ["", "Overview"], ["/menu", "Menu"], ["/meals", "Meals"], ["/feedback", "Feedback"], ["/counts", "Counts"], ["/members", "Members"], ["/coupons", "Coupons"], ["/closures", "Closures"], ["/sick", "Sick meals"], ["/stock", "Stock"], ["/bills", "Bills"], ["/caterer", "Caterer"],
] as const;

export function MessFrame({ s, at }: { s: MessScope; at: (typeof SECTIONS)[number][0] }) {
  if (!s.mess) return null;
  return (
    <div className="mb-4 space-y-3">
      {s.messes.length > 1 && (
        <div className="flex flex-wrap gap-1.5 text-[13px]">
          {s.messes.map((m) => (
            <Link key={m.unit_id} href={`/mess${at}?m=${m.unit_id}`}
              className={`rounded-md border px-2.5 py-1 ${m.unit_id === s.mess!.unit_id ? "border-cx-text bg-cx-text text-white" : "border-cx-line-strong bg-cx-card text-cx-text-2 hover:bg-cx-raised"}`}>{m.name}</Link>
          ))}
        </div>
      )}
      <nav className="flex gap-1 overflow-x-auto border-b border-cx-line" aria-label="Mess sections">
        {SECTIONS.map(([href, label]) => (
          <Link key={href} href={`/mess${href}${s.qs}`} aria-current={href === at ? "page" : undefined}
            className={`-mb-px shrink-0 border-b-2 px-3 py-2 text-[13.5px] ${href === at ? "border-cx-text font-medium text-cx-text" : "border-transparent text-cx-text-2 hover:text-cx-text"}`}>{label}</Link>
        ))}
      </nav>
    </div>
  );
}

export function NoMess() {
  return <p className="rounded-[10px] border border-cx-line bg-cx-card px-5 py-10 text-center text-[13.5px] text-cx-muted">No mess is assigned to you yet. The office or the mess head adds a mess under Units and puts you on it.</p>;
}

export function Hidden({ name, value }: { name: string; value: string | number | null | undefined }) {
  return value === null || value === undefined ? null : <input type="hidden" name={name} value={String(value)} />;
}
