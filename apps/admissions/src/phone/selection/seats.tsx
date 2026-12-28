import { PhoneGroup } from "@/phone/list";
import { Meter } from "@/components/ui";
import { QUOTA, SEAT_CAT, type SeatRow } from "@/lib/selection";

/** Seats on a phone: a block for each programme, a filling bar for each category. */
export function PhoneSeats<P extends { id: number; name: string }>({ programmes, rows, actions, edit }: { programmes: P[]; rows: SeatRow[]; actions: (p: P) => React.ReactNode; edit: (r: SeatRow, name: string) => React.ReactNode }) {
  return (
    <div className="space-y-4">
      {programmes.map((p) => {
        const mine = rows.filter((r) => r.programme_id === p.id);
        const tools = actions(p);
        return (
          <PhoneGroup key={p.id} title={p.name}>
            {[...new Set(mine.map((r) => r.quota))].map((q) => [
              <li key={q} className="bg-[#f6f7fb] px-4 py-1.5 text-[12.5px] text-cx-text-2">{QUOTA[q] ?? q} quota</li>,
              ...mine.filter((r) => r.quota === q).map((r) => (
                <li key={r.seat_id} className="flex items-center gap-3 px-4 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="mb-1 flex justify-between text-[14px] font-medium"><span className="truncate">{SEAT_CAT[r.category] ?? r.category}</span>{r.supernumerary && <span className="text-[12.5px] font-normal text-[#6430d8]">Extra</span>}</p>
                    <Meter value={r.taken} of={r.seats} label={`${r.taken} of ${r.seats} seats given`} />
                  </div>
                  {edit(r, p.name)}
                </li>
              )),
            ])}
            {!mine.length && <li className="px-4 py-3 text-[13.5px] text-cx-muted">No seats set yet</li>}
            {tools && <li className="flex gap-2.5 px-4 py-3 [&>button]:flex-1">{tools}</li>}
          </PhoneGroup>
        );
      })}
    </div>
  );
}
