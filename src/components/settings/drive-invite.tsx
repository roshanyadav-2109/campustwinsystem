"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { createDriveInvite, cancelDriveInvite } from "@/app/dashboard/settings/files/retention-actions";
import type { DriveInvite } from "@/lib/files/retention";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// India time, formatted by hand so the server and the browser agree
function when(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 330 * 60000);
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}, ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}
const STATE: Record<DriveInvite["state"], string> = { waiting: "waiting", used: "connected", cancelled: "cancelled", expired: "expired" };

const NAME = { google: "Google Drive", microsoft: "OneDrive" } as const;

/** Send a one-time link to whoever owns the Google or Microsoft account, when that account isn't signed in on this device. */
export function DriveInviteCard({ invites, connected }: { invites: DriveInvite[]; connected: { google: boolean; microsoft: boolean } }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [provider, setProvider] = useState<"google" | "microsoft">("google");
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  function send(to: string, which: "google" | "microsoft" = provider) {
    setMsg(null); setLink(null); setCopied(false);
    start(async () => {
      const r = await createDriveInvite(to, which);
      if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
      setLink(r.link);
      setMsg({ ok: true, text: r.emailed ? `Invite emailed to ${to.trim().toLowerCase()}. You can also send the link yourself.` : "No email channel is set up, so send this link yourself (WhatsApp, email). It works once and for 7 days." });
      setEmail("");
      router.refresh();
    });
  }
  function cancel(id: number) {
    setMsg(null);
    start(async () => { const r = await cancelDriveInvite(id); if (r.ok) { setLink(null); router.refresh(); } else setMsg({ ok: false, text: r.error }); });
  }

  return (
    <Card>
      <CardHeader title="Invite someone to connect a Drive" />
      <CardBody className="space-y-3 pt-3 text-[13px] text-ink-700">
        <p>If the institution&apos;s Google or Microsoft account isn&apos;t signed in on this device, send a link to the person who looks after it. They open it on any phone or computer, sign in and allow access. They don&apos;t need a CampusTwin login.</p>
        <div className="flex flex-wrap gap-4" role="radiogroup" aria-label="Which Drive">
          {(["google", "microsoft"] as const).map((w) => (
            <label key={w} className="flex items-center gap-2 text-[14px] text-ink-900">
              <input type="radio" name="invite-provider" checked={provider === w} disabled={pending} onChange={() => setProvider(w)} /> {NAME[w]}
            </label>
          ))}
        </div>
        {connected[provider] && <p className="text-ink-500">{NAME[provider]} is already connected. An invite would replace it with the account that accepts.</p>}
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (email.trim()) send(email); }}>
          <Input type="email" className="h-9 w-72" placeholder="office@yourschool.edu.in" value={email} disabled={pending}
            onChange={(e) => setEmail(e.target.value)} aria-label="Email of the person who looks after the account" />
          <Button type="submit" size="sm" disabled={pending || !email.trim()}>{pending ? "Sending" : "Send invite"}</Button>
        </form>
        {msg && <p className={`font-medium ${msg.ok ? "text-up" : "text-down"}`} role="status">{msg.text}</p>}
        {link && (
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-hair bg-[#fafafa] px-3 py-2">
            <code className="min-w-0 flex-1 truncate text-[12px] text-ink-900">{link}</code>
            <Button size="sm" variant="ghost" type="button" onClick={() => { void navigator.clipboard?.writeText(link).then(() => setCopied(true)); }}>{copied ? "Copied" : "Copy link"}</Button>
          </div>
        )}
        {invites.length > 0 && (
          <ul className="divide-y divide-hair rounded-md border border-hair">
            {invites.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2">
                <span className="text-ink-900">{NAME[i.provider ?? "google"]} invite sent to <span className="font-medium">{i.email}</span></span>
                <span className="text-ink-500">· {STATE[i.state]} · {when(i.created_at)}{i.by_name ? ` by ${i.by_name}` : ""}</span>
                {i.state === "waiting" && (
                  <span className="ml-auto flex gap-3">
                    <button type="button" className="text-down hover:underline disabled:opacity-50" disabled={pending} onClick={() => cancel(i.id)}>Cancel</button>
                    <button type="button" className="text-[#0F6CBD] hover:underline disabled:opacity-50" disabled={pending} onClick={() => send(i.email, i.provider ?? "google")}>Resend</button>
                  </span>
                )}
                {(i.state === "expired" || i.state === "cancelled") && (
                  <button type="button" className="ml-auto text-[#0F6CBD] hover:underline disabled:opacity-50" disabled={pending} onClick={() => send(i.email, i.provider ?? "google")}>Send again</button>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}
