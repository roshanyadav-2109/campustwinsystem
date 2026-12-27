import type { HostelScope } from "@/lib/hostel/data";
import { HOSTEL_KIND } from "@/lib/hostel/data";
import { Empty, PickMenu } from "@/components/ui";

// Which hostel (and block) the page is about. The hostel's pages are tabs in the page frame (lib/nav.ts). Links keep ?h= and ?b=.
type At = "" | "/rooms" | "/passes" | "/roll" | "/desk" | "/complaints" | "/booking";

export function HostelFrame({ s, at }: { s: HostelScope; at: At }) {
  if (!s.hostel) return null;
  const here = s.hostel;
  const base = (h: number, b?: number | null) => `/hostel${at}?h=${h}${b ? `&b=${b}` : ""}`;
  const blocks = [
    ...(here.my_level !== "block" ? [{ href: base(here.hostel_id), label: "Whole hostel", on: !s.block }] : []),
    ...s.blocks.filter((b) => b.mine).map((b) => ({ href: base(here.hostel_id, b.unit_id), label: b.name, on: s.block === b.unit_id })),
  ];
  if (s.hostels.length < 2 && !s.blocks.length) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2" role="navigation" aria-label="Hostel and block">
      {s.hostels.length > 1 && <PickMenu label="Hostel" value={here.name} items={s.hostels.map((h) => ({ href: base(h.hostel_id), label: `${h.name} (${HOSTEL_KIND[h.kind] ?? h.kind})`, on: h.hostel_id === here.hostel_id }))} />}
      {s.blocks.length > 0 && blocks.length > 0 && <PickMenu label="Block" value={blocks.find((b) => b.on)?.label ?? "Whole hostel"} items={blocks} />}
    </div>
  );
}

export function NoHostel() {
  return <Empty>No hostel is assigned to you yet. The office or the hostel head adds you under Units.</Empty>;
}

export function Hidden({ name, value }: { name: string; value: string | number | null | undefined }) {
  return value === null || value === undefined ? null : <input type="hidden" name={name} value={String(value)} />;
}
