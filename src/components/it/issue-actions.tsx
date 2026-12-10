"use client";
import { useState, useTransition } from "react";
import Link from "@/components/ui/hover-link";
import { Button } from "@/components/ui/button";
import { sendToOwner } from "@/app/dashboard/it/actions";

// Fix / Send to owner / Raise to Eternity, for one issue or one checker reason.

/** The "Raise to Eternity" address: the new-ticket form, prefilled, with the problem attached. */
export function raiseHref(title: string, product: string, context: unknown): string {
  const q = new URLSearchParams({ title: title.slice(0, 150), product, ctx: JSON.stringify(context).slice(0, 6000) });
  return `/dashboard/it/tickets/new?${q.toString()}`;
}

export function SendButton({ owner, title, reason }: { owner: Record<string, unknown>; title: string; reason: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <Button size="sm" variant="subtle" disabled={pending || !!msg?.ok}
        onClick={() => start(async () => {
          const r = await sendToOwner(owner, title, reason);
          setMsg(r.ok ? { ok: true, text: r.sent === 1 ? "Sent to 1 person" : `Sent to ${r.sent} people` } : { ok: false, text: r.error });
        })}>
        {pending ? "Sending" : "Send to owner"}
      </Button>
      {msg && <span role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-[12px] text-up" : "text-[12px] text-down"}>{msg.text}</span>}
    </span>
  );
}

type Issue = { key: string; product: string; title: string; count: number; detail: string | null; action: "fix" | "send" | "raise"; owner: Record<string, unknown> | null };

export function IssueActions({ issue, fixHref }: { issue: Issue; fixHref: string | null }) {
  const product = issue.product === "other" ? "other" : issue.product;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {fixHref && (fixHref.startsWith("http")
        ? <a href={fixHref} className="rounded-sm border border-hair px-3 py-1.5 text-[13px] font-medium text-ink-900 hover:bg-[#F5F9FE]">Fix</a>
        : <Link href={fixHref} className="rounded-sm border border-hair px-3 py-1.5 text-[13px] font-medium text-ink-900 hover:bg-[#F5F9FE]">Fix</Link>)}
      {issue.action === "send" && issue.owner && <SendButton owner={issue.owner} title={issue.title} reason={`${issue.count}. ${issue.detail ?? ""}`} />}
      <Link href={raiseHref(`${issue.title} (${issue.count})`, product, { issue })} className="text-[13px] text-[#2a5ee0] hover:underline">Raise to Eternity</Link>
    </div>
  );
}
