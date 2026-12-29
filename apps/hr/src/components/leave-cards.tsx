import { Pic } from "@/components/pic";
import { leavePic } from "@/lib/leave-pic";
import { fmtN } from "@/lib/time";

export type Balance = { leave_type_id: number; name: string; is_paid: boolean; credited: number; used: number; remaining: number };

/** One mark for each day of the year's leave: coloured is still there, a crossed grey one is taken (half a day fills half a mark). No words needed. */
function Days({ all, left }: { all: number; left: number }) {
  const n = Math.ceil(Math.max(all, left)), taken = Math.max(0, n - left);
  return (
    <span role="img" aria-label={`${fmtN(left)} left of ${fmtN(all)}, ${fmtN(taken)} taken`} className="mt-2.5 flex flex-wrap gap-[5px]">
      {Array.from({ length: n }, (_, i) => {
        const gone = Math.min(1, Math.max(0, taken - (n - 1 - i)));
        return (
          <span key={i} className="relative h-[17px] w-[17px] overflow-hidden rounded-[4px] bg-[#e6e8ee]">
            {gone < 1 && <span className="absolute inset-y-0 left-0 bg-cx-main" style={{ width: `${(1 - gone) * 100}%` }} />}
            {gone === 1 && <svg viewBox="0 0 17 17" className="absolute inset-0" aria-hidden="true"><path d="M5.5 5.5l6 6M11.5 5.5l-6 6" stroke="#9aa0ae" strokeWidth="1.6" strokeLinecap="round" /></svg>}
          </span>
        );
      })}
    </span>
  );
}

/** Leave left, one card for each kind. */
export function LeaveCards({ items }: { items: Balance[] }) {
  return (
    <ul className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(200px,1fr))] max-sm:grid-cols-2 max-sm:gap-2">
      {items.map((b) => {
        const left = Math.max(0, Number(b.remaining ?? 0)), all = Number(b.credited ?? 0);
        return (
          <li key={b.leave_type_id} className="max-sm:last:odd:col-span-2 edge min-w-0 rounded-xl bg-white px-4 py-3.5">
            <span className="flex items-start justify-between gap-2"><span className="min-w-0"><span className="block truncate text-[14.5px]">{b.name}</span>
              {b.is_paid ? <span className="block text-[23px] font-bold leading-8 tracking-[-0.02em] tabular-nums">{fmtN(b.remaining)}<span className="ml-1.5 text-[13px] font-normal tracking-normal text-cx-text-2">left</span></span> : <span className="block text-[14px] leading-8 text-cx-text-2">Unpaid</span>}</span><Pic name={leavePic(b.name)} size={56} className="max-sm:!h-10 max-sm:!w-10" /></span>
            {b.is_paid && Math.max(all, left) > 0 && Math.max(all, left) <= 45 && <Days all={all} left={left} />}
          </li>
        );
      })}
    </ul>
  );
}
