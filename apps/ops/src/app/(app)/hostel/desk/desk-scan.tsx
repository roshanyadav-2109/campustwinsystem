"use client";
import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import { CameraSubmit } from "@/components/camera-scan";
import { btnGhost, btnPrimary, inputCls, labelCls } from "@/components/ui";
import { checkin } from "../actions";

// Resident in or out at the hostel desk. The direction switches on the spot (no page load) and stays chosen while a
// queue is scanned; a reader's Enter, the camera or the button submits.
export function DeskScan({ hostel }: { hostel: number }) {
  const [dir, setDir] = useState<"in" | "out">("in");
  return (
    <>
      <div className="mb-3 grid grid-cols-2 gap-2">
        {(["in", "out"] as const).map((d) => (
          <button key={d} type="button" aria-pressed={dir === d} onClick={() => { setDir(d); document.getElementById("hd-code")?.focus(); }}
            className={dir === d ? btnPrimary : btnGhost}>{d === "in" ? "Coming in" : "Going out"}</button>
        ))}
      </div>
      <ActionForm action={checkin} className="space-y-3" reset>
        <input type="hidden" name="hostel" value={hostel} /><input type="hidden" name="kind" value={dir} />
        <input id="hd-code" name="code" autoFocus autoComplete="off" placeholder={dir === "in" ? "Scan: coming in" : "Scan: going out"} aria-label="ID card or admission number" className={inputCls} />
        <CameraSubmit field="code" label="Scan cards with the camera" />
        <div><label className={labelCls} htmlFor="note">Note (optional)</label><input id="note" name="note" maxLength={200} className={inputCls} /></div>
        <button className={`${btnPrimary} w-full`}>{dir === "in" ? "Mark in" : "Mark out"}</button>
      </ActionForm>
    </>
  );
}
