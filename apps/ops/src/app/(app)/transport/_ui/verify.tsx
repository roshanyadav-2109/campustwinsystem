"use client";
import { useActionState } from "react";
import { Submit } from "@/components/action-form";
import { CameraSubmit } from "@/components/camera-scan";
import { Status, btnPrimary, inputBase, labelCls } from "@/components/ui";
import type { VerifyResult } from "../actions";

type Action = (prev: VerifyResult, form: FormData) => Promise<VerifyResult>;
const LABEL: Record<string, string> = {
  ok: "Valid pass", wrong_route: "Not this bus's route", revoked: "Pass withdrawn", expired: "Pass expired", inactive: "No longer a rider", unknown: "No such pass",
};

// Type or scan (a barcode scanner types the code and presses Enter) the code on a bus pass. Every check is logged.
export function VerifyPass({ action, buses, bus }: { action: Action; buses: { id: number; code: string }[]; bus?: number | null }) {
  const [state, run] = useActionState(action, null);
  const r = state?.result;
  return (
    <div>
      <form action={run} className="flex flex-wrap items-end gap-2">
        <div><label className={labelCls} htmlFor="pc">Pass code</label>
          <input id="pc" name="code" autoFocus autoComplete="off" required className={inputBase + " w-56 font-mono uppercase"} /></div>
        {buses.length > 0 && (
          <div><label className={labelCls} htmlFor="pb">Checking on bus</label>
            <select id="pb" name="bus_id" defaultValue={bus ?? ""} className={inputBase + " w-40"}>
              <option value="">Any bus</option>{buses.map((b) => <option key={b.id} value={b.id}>{b.code}</option>)}
            </select></div>
        )}
        <Submit className={btnPrimary}>Check</Submit>
        <div className="basis-full"><CameraSubmit field="code" label="Scan the pass with the camera" /></div>
      </form>
      {state?.error && <p role="alert" className="mt-2 text-[13px] text-cx-bad">{state.error}</p>}
      {r && (
        <div className={`mt-3 rounded-md border p-3 text-[13.5px] ${r.result === "ok" ? "border-cx-ok" : "border-cx-bad"}`}>
          <Status tone={r.result === "ok" ? "ok" : "bad"}><span className="text-[15px] font-semibold text-cx-text">{LABEL[r.result] ?? r.result}</span></Status>
          {r.student && (
            <div className="mt-1.5 space-y-0.5 text-cx-text-2">
              <p><span className="font-medium text-cx-text">{r.student}</span> {r.admission_no} {r.class && `· ${r.class}`}</p>
              <p>{r.route} · boards at {r.pickup} · gets off at {r.drop}</p>
              {r.fee_overdue && <p className="text-cx-warn">Transport fee overdue (tell the office; do not refuse the ride).</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
