"use client";
import { useActionState, useState } from "react";
import { help, type HelpResult } from "./actions";
import { btnQuiet } from "@/components/ui";

const when = (ts: string) => new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

// One login's sign-in help: set-password link (no password yet), 2-step reset, devices with sign-out.
export function HelpRow({ user, hasPassword, steps, viaProvider }: { user: string; hasPassword: boolean; steps: number; viaProvider: boolean }) {
  const [res, run, pending] = useActionState((prev: HelpResult, f: FormData) => help(prev, f), null);
  const [copied, setCopied] = useState(false);
  const btn = (action: string, label: string) => <button type="submit" name="action" value={action} disabled={pending} className={btnQuiet}>{label}</button>;
  return (
    <div>
      <form action={run} className="flex flex-wrap gap-x-3">
        <input type="hidden" name="user" value={user} />
        {!hasPassword && !viaProvider && btn("link", "Set-password link")}
        {steps > 0 && btn("reset", "Reset 2-step")}
        {btn("devices", "Devices")}
      </form>
      {res?.error && <p role="alert" className="mt-1 text-[12.5px] text-cx-bad">{res.error}</p>}
      {res?.ok && <p role="status" className="mt-1 text-[12.5px] text-cx-text-2">{res.ok}</p>}
      {res?.link && (
        <div className="mt-1 flex items-center gap-2">
          <input readOnly value={res.link} onFocus={(e) => e.currentTarget.select()} aria-label="One-time link" className="w-full min-w-0 rounded-md border border-cx-line-strong bg-cx-raised px-2 py-1 font-mono text-[12px]" />
          <button type="button" className={btnQuiet} onClick={() => { navigator.clipboard?.writeText(res.link!); setCopied(true); }}>{copied ? "Copied" : "Copy"}</button>
        </div>
      )}
      {res?.devices && (
        res.devices.length ? (
          <ul className="mt-1 space-y-1">
            {res.devices.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-x-3 text-[12.5px] text-cx-text-2">
                <span>{d.name ?? "Not named"} · {[d.browser, d.os].filter(Boolean).join(" on ")}{d.city ? ` · ${d.city}` : ""} · last seen {when(d.last_seen)}</span>
                {d.signed_in > 0 && (
                  <form action={run}>
                    <input type="hidden" name="user" value={user} /><input type="hidden" name="device" value={d.id} />
                    <button type="submit" name="action" value="signout" disabled={pending} className={btnQuiet}>Sign out</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        ) : <p className="mt-1 text-[12.5px] text-cx-muted">No devices recorded.</p>
      )}
    </div>
  );
}
