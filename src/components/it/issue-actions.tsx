"use client";
import { Btn } from "@/ui/parts";
import { State, useAct } from "@/components/student/records";
import { Problem } from "@/components/settings/kit";
import { sendToOwner } from "@/app/dashboard/it/actions";

// Fix, tell the person who can, or ask Eternity: for one problem or one reason of the checker.

/** The "Ask Eternity" address: the new-ticket form, filled in, with the problem attached. */
export function raiseHref(title: string, product: string, context: unknown): string {
  const q = new URLSearchParams({ title: title.slice(0, 150), product, ctx: JSON.stringify(context).slice(0, 6000) });
  return `/dashboard/it/tickets/new?${q.toString()}`;
}

export function SendButton({ owner, title, reason }: { owner: Record<string, unknown>; title: string; reason: string }) {
  const act = useAct();
  const send = () => act.run(async () => { const r = await sendToOwner(owner, title, reason); return r.ok ? { ok: true, message: r.sent === 1 ? "Sent to 1 person" : `Sent to ${r.sent} people` } : r; });
  return (
    <>
      {act.said?.ok ? <span role="status"><State kind="ok" word={act.said.text} full /></span> : <Btn disabled={act.pending} onClick={send}>{act.pending ? "Sending" : "Tell the person who can"}</Btn>}
      <Problem act={act} />
    </>
  );
}

type Issue = { key: string; product: string; title: string; count: number; detail: string | null; action: "fix" | "send" | "raise"; owner: Record<string, unknown> | null };

export function IssueActions({ issue, fixHref }: { issue: Issue; fixHref: string | null }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {fixHref && (fixHref.startsWith("http") ? <a href={fixHref} className="kc-btn kc-btn-primary kc-btn-md">Fix it</a> : <Btn kind="primary" href={fixHref}>Fix it</Btn>)}
      {issue.action === "send" && issue.owner && <SendButton owner={issue.owner} title={issue.title} reason={`${issue.count}. ${issue.detail ?? ""}`} />}
      <Btn href={raiseHref(`${issue.title} (${issue.count})`, issue.product, { issue })}>Ask Eternity</Btn>
    </div>
  );
}
