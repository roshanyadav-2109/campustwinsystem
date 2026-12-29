import { Pic } from "@/components/pic";
import { leavePic } from "@/lib/leave-pic";
import { fmtN } from "@/lib/time";

export type Balance = { leave_type_id: number; name: string; is_paid: boolean; credited: number; used: number; remaining: number };
/** Leave left, one card for each kind: the big number is what is left, the bar is what is used of the year. */
export function LeaveCards({ items }: { items: Balance[] }) {
  return (
    <ul className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(200px,1fr))] max-sm:grid-cols-2 max-sm:gap-2">
      {items.map((b) => {
        const left = Number(b.remaining ?? 0), all = Number(b.credited ?? 0), used = Number(b.used ?? 0), share = all > 0 ? Math.min(100, (used / all) * 100) : 0;
        return (
          <li key={b.leave_type_id} className="max-sm:last:odd:col-span-2 edge min-w-0 rounded-xl bg-white px-4 py-3.5">
            <span className="flex items-start justify-between gap-2"><span className="min-w-0"><span className="block truncate text-[14.5px]">{b.name}</span>
              {b.is_paid ? <span className="block text-[23px] font-bold leading-8 tracking-[-0.02em] tabular-nums">{fmtN(left)}<span className="ml-1.5 text-[13px] font-normal tracking-normal text-cx-text-2">left</span></span> : <span className="block text-[14px] leading-8 text-cx-text-2">Unpaid</span>}</span><Pic name={leavePic(b.name)} size={42} /></span>
            {b.is_paid && <><span role="img" aria-label={`${fmtN(used)} used of ${fmtN(all)}`} className="mt-2 block h-2 overflow-hidden rounded-full bg-[#e2ebff]"><span className="block h-full rounded-full bg-cx-main" style={{ width: `${share}%` }} /></span>
              <span className="mt-1.5 block text-[12.5px] text-cx-text-2">{fmtN(used)} used of {fmtN(all)}</span></>}
          </li>
        );
      })}
    </ul>
  );
}
