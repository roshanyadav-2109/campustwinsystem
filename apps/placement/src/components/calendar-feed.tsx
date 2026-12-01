"use client";
import { useActionState, useState } from "react";
import { calendarFeed, type FeedResult } from "@/app/(app)/calendar-feed-actions";
import { btnQuiet } from "@/components/ui";

// "Subscribe in Google Calendar or Outlook": makes (or stops) the person's private calendar link. The link is shown once.
export function CalendarFeed({ office }: { office: boolean }) {
  const [res, run, pending] = useActionState((prev: FeedResult, f: FormData) => calendarFeed(prev, f), null);
  const [copied, setCopied] = useState(false);
  return (
    <form action={run} className="rounded-md border border-cx-line bg-cx-card px-4 py-3 text-[13px]">
      <input type="hidden" name="office" value={office ? "1" : "0"} />
      <p className="text-cx-text-2">Subscribe in Google Calendar or Outlook with a private link (it keeps itself up to date). Anyone with the link sees these events, so keep it to yourself.</p>
      <div className="mt-1 flex flex-wrap gap-x-3">
        <button type="submit" name="action" value="make" disabled={pending} className={btnQuiet}>Make a subscription link</button>
        <button type="submit" name="action" value="stop" disabled={pending} className={btnQuiet}>Stop the link</button>
      </div>
      {res?.error && <p role="alert" className="mt-1 text-cx-bad">{res.error}</p>}
      {res?.ok && <p role="status" className="mt-1 text-cx-text-2">{res.ok}</p>}
      {res?.link && (
        <div className="mt-1 flex items-center gap-2">
          <input readOnly value={res.link} onFocus={(e) => e.currentTarget.select()} aria-label="Calendar subscription link" className="w-full min-w-0 rounded-md border border-cx-line-strong bg-cx-raised px-2 py-1 font-mono text-[12px]" />
          <button type="button" className={btnQuiet} onClick={() => { navigator.clipboard?.writeText(res.link!); setCopied(true); }}>{copied ? "Copied" : "Copy"}</button>
        </div>
      )}
    </form>
  );
}
