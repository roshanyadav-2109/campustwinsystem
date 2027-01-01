"use client";
import { useRef } from "react";
import { Who } from "@/components/who";
import { Icon } from "@/components/icons";
import { Table, td, inputBase, btnGhost, btnPrimary, type Head } from "@/components/ui";
import { rateText, rupees, units, type WorkRow } from "@/lib/work-pay";
import { useWork } from "./use-work";

const HEAD: Head[] = [{ label: "Staff member" }, { label: "ID no." }, { label: "How paid" }, { label: "Attendance" }, { label: "Last month", right: true }, { label: "This month" }, { label: "Pay", right: true }, { label: "Note" }];

/** Everyone whose pay changes, on one sheet (owner, 1 Jan 2027). */
export function WorkSheet({ month, rows, manage }: { month: string; rows: WorkRow[]; manage: boolean }) {
  const w = useWork(month, rows), file = useRef<HTMLInputElement>(null);
  return (
    <section className="edge rounded-xl bg-white pt-3.5">
      {manage && (
        <div className="flex flex-wrap items-center justify-end gap-2.5 px-5 pb-3">
          {w.message && <p role="status" className={`mr-auto text-[13.5px] ${w.message.bad ? "text-cx-bad" : "text-cx-ok"}`}>{w.message.text}</p>}
          <button type="button" className={btnGhost} onClick={w.sheet}><Icon name="file" size={16} />Sheet to fill</button>
          <input ref={file} type="file" accept=".xlsx,.csv" className="hidden" aria-label="Excel file" onChange={(e) => { void w.bring(e.target.files?.[0]); e.target.value = ""; }} />
          <button type="button" className={btnGhost} onClick={() => file.current?.click()}><Icon name="upload" size={16} />Bring from Excel</button>
        </div>
      )}
      <Table head={HEAD} min={1080}>
        {rows.map((r) => {
          const t = w.at(r), can = manage && w.open(r), p = w.pay(r), money = r.basis === "varies";
          return (
            <tr key={r.employee_id}>
              <td className={td}><Who id={r.employee_id} name={r.name} /></td>
              <td className={td}>{r.code}</td>
              <td className={`${td} whitespace-nowrap`}>{rateText(r.basis, r.rate)}</td>
              <td className={`${td} whitespace-nowrap`}>{r.counted != null && units(r.basis, r.counted)}{!!r.no_time && <span className="block text-[12px] text-cx-warn">{r.no_time} {r.no_time === 1 ? "day" : "days"} without time</span>}</td>
              <td className={`${td} whitespace-nowrap text-right tabular-nums`}>{r.last_amount != null ? rupees(r.last_amount) : "New"}{r.last_qty != null && !money && <span className="block text-[12px] text-cx-text-2">{units(r.basis, r.last_qty)}</span>}</td>
              <td className={`${td} whitespace-nowrap`}>
                <span className="flex items-center gap-2">
                  {money && <span aria-hidden="true">₹</span>}
                  <input name={`v.${r.employee_id}`} value={t.value} disabled={!can} inputMode="decimal" onChange={(e) => w.set(r, { value: e.target.value })} aria-label={`${money ? "Amount" : r.basis === "class" ? "Classes" : r.basis === "day" ? "Days" : "Hours"} for ${r.name}`} aria-invalid={w.wrong(r)}
                    placeholder={r.counted != null ? String(r.counted) : ""} className={`${inputBase} ${money ? "w-28" : "w-20"} tabular-nums ${w.wrong(r) ? "!shadow-[0_0_0_1.5px_#dc2626]" : ""}`} />
                  {!money && <span className="text-cx-text-2">{r.basis === "class" ? "classes" : `${r.basis}s`}</span>}
                </span>
              </td>
              <td className={`${td} whitespace-nowrap text-right font-semibold tabular-nums`}>{p != null ? rupees(p) : <span className="font-normal text-cx-warn">To fill</span>}</td>
              <td className={td}>{r.locked ? <span className="text-cx-text-2">Sent for approval</span> : r.me ? <span className="text-cx-text-2">Your own pay</span>
                : <input name={`n.${r.employee_id}`} value={t.note} disabled={!can} maxLength={120} onChange={(e) => w.set(r, { note: e.target.value })} aria-label={`Note for ${r.name}`} className={`${inputBase} w-full min-w-32`} />}</td>
            </tr>
          );
        })}
      </Table>
      {manage && (
        <div className="sticky bottom-0 flex items-center justify-end gap-4 rounded-b-xl border-t border-cx-line bg-white px-5 py-3">
          <span aria-live="polite" className="text-[13px] text-cx-text-2">{w.changed.length > 0 && `${w.changed.length} ${w.changed.length === 1 ? "person" : "people"} changed`}</span>
          <button type="button" className={btnPrimary} disabled={w.saving || !w.changed.length} onClick={w.save}>{w.saving ? "Saving…" : "Save"}</button>
        </div>
      )}
    </section>
  );
}
