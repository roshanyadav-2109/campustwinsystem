"use client";
import { useState } from "react";
import { ActionForm, Submit } from "@/components/action-form";
import { btnPrimary, inputCls, labelCls } from "@/components/ui";
import { ROUND_KIND, istValue } from "@/lib/drive";
import type { ActionResult } from "@/components/action-form";

export type RoundRow = { id?: number; seq?: number; name?: string; kind?: string; mode?: string; starts_at?: string | null; ends_at?: string | null; venue?: string | null;
  meet_provider?: string | null; elimination?: boolean; assessment_url?: string | null };

// A round of a drive. Online rounds get a link: Google Meet / Microsoft Teams made with the institution's connected calendar
// (only offered when connected), or a pasted https link (Zoom, Webex, anything).
export function RoundForm({ action, driveId, r, meet, submit }: {
  action: (p: ActionResult, f: FormData) => Promise<ActionResult>; driveId: number; r?: RoundRow; meet: { google: boolean; teams: boolean }; submit: string;
}) {
  const [mode, setMode] = useState(r?.mode ?? "in_person");
  const [prov, setProv] = useState(r?.meet_provider ?? "own");
  const v = (x: unknown) => (x == null ? "" : String(x));
  return (
    <ActionForm action={action} reset={!r?.id} className="grid gap-3 sm:grid-cols-4">
      <input type="hidden" name="drive" value={driveId} />
      {r?.id && <input type="hidden" name="id" value={r.id} />}
      <div className="sm:col-span-2"><label className={labelCls}>Round name</label><input name="name" required maxLength={120} defaultValue={v(r?.name)} className={inputCls} placeholder="Technical interview" /></div>
      <div><label className={labelCls}>Kind</label><select name="kind" defaultValue={r?.kind ?? "other"} className={inputCls}>{Object.entries(ROUND_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <div><label className={labelCls}>Order</label><input name="seq" type="number" min={1} max={30} defaultValue={v(r?.seq)} className={inputCls} placeholder="Next" /></div>
      <div><label className={labelCls}>Starts (India time)</label><input name="starts_at" type="datetime-local" defaultValue={istValue(r?.starts_at)} className={inputCls} /></div>
      <div><label className={labelCls}>Ends</label><input name="ends_at" type="datetime-local" defaultValue={istValue(r?.ends_at)} className={inputCls} /></div>
      <div><label className={labelCls}>Mode</label><select name="mode" value={mode} onChange={(e) => setMode(e.target.value)} className={inputCls}><option value="in_person">In person</option><option value="online">Online</option></select></div>
      {mode === "in_person" ? (
        <div><label className={labelCls}>Venue</label><input name="venue" maxLength={200} defaultValue={v(r?.venue)} className={inputCls} /></div>
      ) : (
        <div><label className={labelCls}>Video link</label>
          <select name="meet_provider" value={prov} onChange={(e) => setProv(e.target.value)} className={inputCls}>
            <option value="own">Paste my own link</option>
            {meet.google && <option value="google">Make a Google Meet link</option>}
            {meet.teams && <option value="teams">Make a Microsoft Teams link</option>}
          </select></div>
      )}
      {mode === "online" && prov === "own" && <div className="sm:col-span-2"><label className={labelCls}>Meeting link</label><input name="meet_url" type="url" required maxLength={600} className={inputCls} placeholder={r?.id && r.meet_provider === "own" ? "Leave empty to keep the current link" : "https://"} /></div>}
      <div className="sm:col-span-2"><label className={labelCls}>Online test link (optional)</label><input name="assessment_url" type="url" maxLength={600} defaultValue={v(r?.assessment_url)} className={inputCls} placeholder="https://" /></div>
      <label className="flex items-center gap-2 text-[13px] sm:col-span-2"><input type="checkbox" name="elimination" defaultChecked={r?.elimination ?? true} /> Students who do not clear this round are out</label>
      <div className="sm:col-span-4"><Submit className={btnPrimary}>{submit}</Submit></div>
    </ActionForm>
  );
}
