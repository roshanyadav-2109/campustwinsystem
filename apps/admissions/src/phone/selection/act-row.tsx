import { PhoneRow } from "@/phone/list";
import { Meter } from "@/components/ui";

/** A phone row with its own button beside it, or buttons under it. */
export function ActRow({ side, under, ...row }: React.ComponentProps<typeof PhoneRow> & { side?: React.ReactNode; under?: React.ReactNode }) {
  return (
    <li>
      <div className="flex items-center">
        <ul className="min-w-0 flex-1"><PhoneRow {...row} /></ul>
        {side && <div className="shrink-0 pr-4">{side}</div>}
      </div>
      {under && <div className="flex flex-wrap items-center gap-2 px-4 pb-3 pl-[70px]">{under}</div>}
    </li>
  );
}
/** A round soft mark for a row, around a logo or a drawing. */
export function Round({ children, bg = "#eef4fd" }: { children: React.ReactNode; bg?: string }) {
  return <span aria-hidden="true" className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full" style={{ background: bg }}>{children}</span>;
}
/** How full: a thin bar with the two numbers. */
export function Bar({ value, of }: { value: number; of: number }) {
  return <span className="mt-1.5 block"><Meter value={value} of={of} /></span>;
}
