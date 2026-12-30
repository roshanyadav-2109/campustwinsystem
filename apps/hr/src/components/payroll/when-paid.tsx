"use client";
import { useState } from "react";
import { inputCls, labelCls } from "@/components/ui";

/** How often, then only the date that this needs: a month for monthly pay, a first day for the rest. */
export function WhenPaid({ options, month }: { options: [string, string][]; month: string }) {
  const [freq, setFreq] = useState("monthly");
  return (
    <>
      <div>
        <label htmlFor="run-freq" className={labelCls}>How often paid</label>
        <select required id="run-freq" name="frequency" value={freq} onChange={(e) => setFreq(e.target.value)} className={inputCls}>
          {options.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      {freq === "monthly" ? (
        <div>
          <label htmlFor="run-month" className={labelCls}>Month</label>
          <input required id="run-month" name="month" type="month" defaultValue={month} className={inputCls} />
        </div>
      ) : (
        <div>
          <label htmlFor="run-start" className={labelCls}>First day</label>
          <input required id="run-start" name="start" type="date" className={inputCls} />
          {freq === "semi_monthly" && <p className="mt-1.5 text-[13px] text-cx-text-2">Choose the 1st or the 16th.</p>}
        </div>
      )}
    </>
  );
}
