"use client";
import { useActionState, useState } from "react";
import { createFeed, type FeedResult } from "./actions";
import { btnGhost, btnPrimary, inputCls, labelCls } from "@/components/ui";

type Cal = { id: number; name: string };

// Makes a link and shows it once, with one-click ways to add it to Google Calendar, Outlook and Apple Calendar.
export function NewLink({ canTeam, canAll, calendars }: { canTeam: boolean; canAll: boolean; calendars: Cal[] }) {
  const [res, run, pending] = useActionState(async (_: FeedResult, f: FormData) => createFeed(null, f), null as FeedResult);
  const [copied, setCopied] = useState(false);
  const webcal = res?.url ? res.url.replace(/^https:/, "webcal:") : "";
  return (
    <div>
      <form action={run} className="flex flex-wrap items-end gap-3">
        <div>
          <label className={labelCls} htmlFor="kind">Calendar</label>
          <select id="kind" name="kind" className={inputCls} defaultValue="me">
            <option value="me">My leave, holidays and shifts</option>
            {canTeam && <option value="team">Team leave</option>}
            {calendars.length > 0 && <option value="holidays">Holiday calendar</option>}
          </select>
        </div>
        {calendars.length > 0 && (
          <div>
            <label className={labelCls} htmlFor="calendar">Holiday calendar (for holidays)</label>
            <select id="calendar" name="calendar" className={inputCls}>{calendars.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          </div>
        )}
        {canAll && <label className="flex items-center gap-2 pb-2 text-[13px] text-cx-text-2"><input type="checkbox" name="all" /> Team leave: everyone (HR)</label>}
        <button type="submit" disabled={pending} className={btnPrimary}>{pending ? "Making link…" : "Make link"}</button>
      </form>
      {res?.error && <p role="alert" className="mt-2 text-[13px] text-cx-bad">{res.error}</p>}
      {res?.url && (
        <div className="mt-4 rounded-md border border-cx-border p-4">
          <p className="text-[13px] font-medium text-cx-text">{res.label}: your private link (shown once)</p>
          <p className="mt-1 text-[12.5px] text-cx-muted">Anyone with this link can see these entries, so do not share it. Making a new link of the same kind, or revoking it below, stops this one.</p>
          <input readOnly value={res.url} onFocus={(e) => e.currentTarget.select()} className={inputCls + " mt-2 font-mono text-[12px]"} aria-label="Calendar link" />
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={btnGhost} onClick={() => { void navigator.clipboard?.writeText(res.url!); setCopied(true); }}>{copied ? "Copied" : "Copy link"}</button>
            <a className={btnGhost} href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`} target="_blank" rel="noreferrer">Add to Google Calendar</a>
            <a className={btnGhost} href={webcal}>Open in Apple Calendar or Outlook</a>
          </div>
          <p className="mt-2 text-[12px] text-cx-muted">Outlook on the web: Add calendar, Subscribe from web, paste the link. Calendar apps refresh it on their own schedule, often every few hours to a day.</p>
        </div>
      )}
    </div>
  );
}
