import type { MessScope } from "@/lib/mess/data";
import { Empty, PickMenu } from "@/components/ui";

// Which mess the page is about. The mess's pages are tabs in the page frame (lib/nav.ts). Links keep ?m=.
type At = "" | "/menu" | "/meals" | "/feedback" | "/counts" | "/members" | "/coupons" | "/closures" | "/sick" | "/stock" | "/bills" | "/caterer";

export function MessFrame({ s, at }: { s: MessScope; at: At }) {
  if (!s.mess || s.messes.length < 2) return null;
  return (
    <div className="mb-4">
      <PickMenu label="Mess" value={s.mess.name} items={s.messes.map((m) => ({ href: `/mess${at}?m=${m.unit_id}`, label: m.name, on: m.unit_id === s.mess!.unit_id }))} />
    </div>
  );
}

export function NoMess() {
  return <Empty>No mess is assigned to you yet. The office or the mess head adds you under Units.</Empty>;
}

export function Hidden({ name, value }: { name: string; value: string | number | null | undefined }) {
  return value === null || value === undefined ? null : <input type="hidden" name={name} value={String(value)} />;
}
