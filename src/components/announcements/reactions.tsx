"use client";
// The two reactions to a notice, as emoji with their counts (owner, 28 Dec 2026). The same buttons stand in the row of the list and in
// the open notice, so nobody has to open a notice to react. The press shows at once and is taken back if it could not be saved.
import { useState } from "react";
import { reactToNotice } from "@/app/dashboard/announcements/notice-actions";
import type { NoticeExtra } from "@/lib/notice-types";

const KINDS = [["like", "👍", "Like"], ["ack", "✅", "Got it"]] as const;

export function Reactions({ id, extra, onChanged, big, about }: { id: number; extra: NoticeExtra; onChanged: (patch: Partial<NoticeExtra>) => void; /** with the words, in an open notice */ big?: boolean; /** the notice's title, for a screen reader in a list */ about?: string }) {
  const [busy, setBusy] = useState(false);
  const [no, setNo] = useState<string | null>(null);
  if (!extra.reactions) return null;
  const press = async (kind: "like" | "ack") => {
    if (busy) return;
    const was = { mine: extra.mine, like: extra.like, ack: extra.ack }, next = extra.mine === kind ? null : kind;
    const d = (k: "like" | "ack") => (extra.mine === k ? -1 : 0) + (next === k ? 1 : 0);
    setBusy(true); setNo(null);
    onChanged({ mine: next, like: extra.like + d("like"), ack: extra.ack + d("ack") });
    const r = await reactToNotice(id, next).catch(() => ({ ok: false as const, error: "That was not saved. Check your connection and try again." }));
    if (!r.ok) { onChanged(was); setNo(r.error); }
    setBusy(false);
  };
  return (
    <div className="react" data-big={big ? "" : undefined} role="group" aria-label={about ? `Reactions to ${about}` : "Reactions"}>
      {KINDS.map(([kind, emoji, word]) => {
        const n = extra[kind], inside = <><span aria-hidden="true" className="react-e">{emoji}</span>{big && <span>{word}</span>}{(n > 0 || !extra.can) && <b>{n}</b>}</>;
        return extra.can
          ? <button key={kind} type="button" title={word} aria-label={`${word}, ${n}`} aria-pressed={extra.mine === kind} onClick={() => void press(kind)}>{inside}</button>
          : <span key={kind} className="react-n" role="img" title={word} aria-label={`${word}, ${n}`}>{inside}</span>;
      })}
      {no && <p role="alert" className="react-no">{no}</p>}
    </div>
  );
}
