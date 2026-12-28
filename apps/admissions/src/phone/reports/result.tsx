import { Empty } from "@/components/ui";
import { PhoneGroup } from "@/phone/list";
import type { Result } from "@/app/(app)/reports/custom/spec";

const show = (v: unknown, type: string) => (v == null ? "" : type === "n" ? Number(v).toLocaleString("en-IN") : String(v));
/** A made report on a phone: each row as a block, so no column runs off the side. */
export function PhoneResult({ r, export: out }: { r: Result; export: React.ReactNode }) {
  const [first, ...rest] = r.columns;
  return (
    <PhoneGroup title={`${r.rows.length.toLocaleString("en-IN")} row${r.rows.length === 1 ? "" : "s"}`} right={out}>
      {r.rows.length ? r.rows.slice(0, 300).map((row, i) => (
        <li key={i} className="px-4 py-3">
          <p className="truncate text-[14.5px] font-semibold">{show(row[first.key], first.type)}</p>
          {rest.map((c) => <p key={c.key} className="flex justify-between gap-4 text-[13px] leading-5"><span className="shrink-0 text-cx-muted">{c.label}</span><span className="min-w-0 truncate">{show(row[c.key], c.type)}</span></p>)}
        </li>
      )) : <li><Empty>Nothing matches</Empty></li>}
      {r.rows.length > 300 && <li className="px-4 py-3 text-[13px] text-cx-muted">First 300 shown. Export has all.</li>}
    </PhoneGroup>
  );
}
