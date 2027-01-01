"use client";
import { Face } from "@/components/who";
import { btnPrimary } from "@/components/ui";
import { rateText, rupees, units, type WorkRow } from "@/lib/work-pay";
import { useWork } from "@/components/payroll/use-work";

/** The month's sheet on a phone: the person, last month under the name, and one big box to type in. */
export function PhoneWork({ month, rows, manage }: { month: string; rows: WorkRow[]; manage: boolean }) {
  const w = useWork(month, rows);
  return (
    <div>
      <ul className="-mx-1">
        {rows.map((r) => {
          const t = w.at(r), can = manage && w.open(r), p = w.pay(r), money = r.basis === "varies";
          return (
            <li key={r.employee_id} className="flex items-center gap-3 px-1 py-3">
              <Face id={r.employee_id} size={44} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold leading-5">{r.name}</span>
                <span className="mt-0.5 block truncate text-[13px] text-cx-text-2">{rateText(r.basis, r.rate)}</span>
                {r.last_amount != null && <span className="block truncate text-[13px] text-cx-text-2">Last month {rupees(r.last_amount)}</span>}
              </span>
              <span className="flex w-[116px] shrink-0 flex-col items-end gap-1">
                <input value={t.value} disabled={!can} inputMode="decimal" onChange={(e) => w.set(r, { value: e.target.value })} aria-label={`${money ? "Amount" : units(r.basis, 2).slice(2)} for ${r.name}`} aria-invalid={w.wrong(r)}
                  placeholder={r.counted != null ? units(r.basis, r.counted) : money ? "₹" : "classes"}
                  className={`h-12 w-full rounded-lg bg-[#f1f2f4] px-3 text-right text-[17px] font-semibold tabular-nums outline-none placeholder:text-[14px] placeholder:font-normal placeholder:text-cx-text-2 focus:ring-2 focus:ring-cx-main/40 disabled:opacity-60 ${w.wrong(r) ? "ring-2 ring-[#dc2626]" : ""}`} />
                {!money && p != null && <span className="text-[13px] font-medium tabular-nums">{rupees(p)}</span>}
                {r.locked && <span className="text-[12px] text-cx-text-2">Sent</span>}
              </span>
            </li>
          );
        })}
      </ul>
      {w.message && <p role="status" className={`py-2 text-center text-[14px] ${w.message.bad ? "text-cx-bad" : "text-cx-ok"}`}>{w.message.text}</p>}
      {manage && w.changed.length > 0 && <div className="sticky bottom-[72px] pt-3"><button type="button" className={`${btnPrimary} !h-12 w-full !text-[15px]`} disabled={w.saving} onClick={w.save}>{w.saving ? "Saving…" : "Save"}</button></div>}
    </div>
  );
}
