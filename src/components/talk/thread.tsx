"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/empty";
import { talkHome, viewThread, postReply, acceptReply, vote, moderate, flag, follow, type Home, type ThreadView } from "@/lib/talk-live";
import { Banner, Body, Note, tagChip, when, type Msg } from "@/components/talk/talk";

// One TALK thread: the post, replies (accepted answer first), upvotes, follow, report; moderators pin, lock, hide, move, retag.
export function TalkThread({ id }: { id: number }) {
  const [home, setHome] = useState<Home | null>(null);
  const [t, setT] = useState<ThreadView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const reload = useCallback(async () => {
    const r = await viewThread(id);
    if (!r.ok) { setErr(r.error); return; }
    setErr(null);
    setT(r.data);
  }, [id]);
  useEffect(() => {
    let live = true;
    (async () => {
      const [h] = await Promise.all([talkHome(), reload()]);
      if (live && h.ok) setHome(h.data);
    })();
    return () => { live = false; };
  }, [reload]);
  // new replies while the thread is open
  useEffect(() => {
    const tick = setInterval(() => { if (document.visibilityState === "visible") void reload(); }, 30000);
    return () => clearInterval(tick);
  }, [reload]);
  const act = async (fn: () => Promise<{ ok: boolean; error?: string }>, done: string) => {
    setBusy(true); setMsg(null);
    const r = await fn();
    setBusy(false);
    setMsg(r.ok ? { ok: true, text: done } : { ok: false, text: r.error ?? "Failed." });
    if (r.ok) await reload();
    return r.ok;
  };
  const back = <Link href="/dashboard/talk" className="text-[13px] text-[#0F6CBD] hover:underline">Back to {home?.space.name ?? "TALK"}</Link>;
  if (err) return <div className="space-y-2">{back}<EmptyState art="nothing-yet" title="This thread cannot be opened" hint={err} /></div>;
  if (!t) return <p className="text-[13px] text-ink-500">Loading...</p>;
  const askReason = () => { if (reason.trim().length < 3) { setMsg({ ok: false, text: "Write the reason in the box first (the writer sees it)." }); return null; } return reason.trim(); };
  return (
    <div className="space-y-3">
      {home && <Banner home={home} />}
      <div className="flex flex-wrap items-center gap-3">{back}<Note m={msg} /></div>
      <Card>
        <CardHeader title={t.title} />
        <CardBody className="space-y-2 text-[13px]">
          <p className="flex flex-wrap items-center gap-1.5 text-[12px] text-ink-500">
            <span>{t.category} · {t.author} · {t.author_role}{t.author_campus ? `, ${t.author_campus}` : ""} · {when(t.created_at)}</span>
            {t.tags.map((g) => <span key={g.id} className={tagChip(g.campus_id != null)}>{g.campus_id != null ? g.name : `#${g.name}`}</span>)}
          </p>
          {t.pinned && <p className="text-[12px] font-medium text-ink-900">Pinned by a moderator</p>}
          {t.hidden && <p className="text-down">Hidden by a moderator{t.hidden_reason ? `: ${t.hidden_reason}` : ""}.</p>}
          {t.locked && <p className="text-ink-500">This thread is locked: no new replies.</p>}
          <Body text={t.body} />
          <div className="flex flex-wrap items-center gap-2">
            {!t.mine && t.can_vote && <Button size="sm" variant="subtle" disabled={busy} onClick={() => act(() => vote(t.id, null), t.voted ? "Upvote taken back." : "Upvoted.")}>{t.voted ? "Upvoted" : "Upvote"} ({t.upvotes})</Button>}
            {(t.mine || !t.can_vote) && <span className="text-[12px] text-ink-500">{t.upvotes} upvote{t.upvotes === 1 ? "" : "s"}</span>}
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(() => follow(t.id, !t.following), t.following ? "You no longer follow this thread." : "Following: you are told of new replies.")}>{t.following ? "Following" : "Follow"}</Button>
            {!t.mine && <Button size="sm" variant="ghost" disabled={busy} onClick={() => { const r = window.prompt("What is wrong with this post?"); if (r) void act(() => flag(t.id, null, r), "Reported to the moderators."); }}>Report</Button>}
          </div>
          {t.can_moderate && home && <ModPanel t={t} home={home} busy={busy} reason={reason} setReason={setReason} act={act} askReason={askReason} />}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={`${t.replies.length} repl${t.replies.length === 1 ? "y" : "ies"}`} />
        <CardBody className="space-y-0 p-0">
          {t.replies.map((r) => (
            <div key={r.id} className={`border-t border-hair px-4 py-2.5 text-[13px] first:border-t-0 ${r.accepted ? "bg-[#F1FAF1]" : ""}`}>
              <p className="text-[12px] text-ink-500">{r.accepted && <b className="mr-1 text-up">Accepted answer</b>}{r.author} · {r.author_role}{r.author_campus ? `, ${r.author_campus}` : ""} · {when(r.created_at)}{r.hidden ? ` · hidden${r.hidden_reason ? `: ${r.hidden_reason}` : ""}` : ""}</p>
              <div className="mt-0.5"><Body text={r.body} /></div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                {!r.mine && t.can_vote && <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(() => vote(null, r.id), r.voted ? "Upvote taken back." : "Upvoted.")}>{r.voted ? "Upvoted" : "Upvote"} ({r.upvotes})</Button>}
                {t.can_accept && !r.hidden && <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(() => acceptReply(r.id), r.accepted ? "No longer the answer." : "Marked as the answer.")}>{r.accepted ? "Not the answer" : "Mark as the answer"}</Button>}
                {!r.mine && <Button size="sm" variant="ghost" disabled={busy} onClick={() => { const x = window.prompt("What is wrong with this reply?"); if (x) void act(() => flag(t.id, r.id, x), "Reported to the moderators."); }}>Report</Button>}
                {t.can_moderate && (r.hidden
                  ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(() => moderate(null, r.id, "unhide"), "Shown again.")}>Show again</Button>
                  : <Button size="sm" variant="ghost" disabled={busy} onClick={() => { const x = askReason(); if (x) void act(() => moderate(null, r.id, "hide", { reason: x }), "Hidden."); }}>Hide</Button>)}
                {t.can_moderate && t.flags.some((f) => f.reply_id === r.id) && <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(() => moderate(null, r.id, "dismiss"), "Report dismissed.")}>Dismiss report</Button>}
              </div>
            </div>
          ))}
          {t.can_reply ? (
            <div className="space-y-2 border-t border-hair px-4 py-3">
              <Textarea className="min-h-24 text-[13px]" aria-label="Your reply" placeholder="Write a reply (your name is shown with it)" value={reply} maxLength={10000} onChange={(e) => setReply(e.target.value)} />
              <Button size="sm" disabled={busy || !reply.trim()} onClick={async () => { if (await act(() => postReply(t.id, reply), "Replied.")) setReply(""); }}>Reply</Button>
            </div>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}

function ModPanel({ t, home, busy, reason, setReason, act, askReason }: {
  t: ThreadView; home: Home; busy: boolean; reason: string; setReason: (v: string) => void;
  act: (fn: () => Promise<{ ok: boolean; error?: string }>, done: string) => Promise<boolean>; askReason: () => string | null;
}) {
  const [cat, setCat] = useState<number>(t.category_id);
  const [tags, setTags] = useState(t.tags.filter((g) => g.campus_id == null).map((g) => g.name).join(", "));
  const [campuses, setCampuses] = useState<number[]>(t.tags.filter((g) => g.campus_id != null).map((g) => g.campus_id!));
  return (
    <div className="space-y-1.5 rounded-sm border border-hair p-2 text-[12px]">
      <p className="font-medium text-ink-700">Moderate{t.flags.length ? `: ${t.flags.length} report${t.flags.length > 1 ? "s" : ""}: ${t.flags.map((f) => f.reason).join("; ")}` : ""}</p>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button size="sm" variant="subtle" disabled={busy} onClick={() => act(() => moderate(t.id, null, t.pinned ? "unpin" : "pin"), t.pinned ? "Unpinned." : "Pinned.")}>{t.pinned ? "Unpin" : "Pin"}</Button>
        <Button size="sm" variant="subtle" disabled={busy} onClick={() => act(() => moderate(t.id, null, t.locked ? "unlock" : "lock"), t.locked ? "Unlocked." : "Locked.")}>{t.locked ? "Unlock" : "Lock"}</Button>
        {t.hidden ? <Button size="sm" variant="subtle" disabled={busy} onClick={() => act(() => moderate(t.id, null, "unhide"), "Shown again.")}>Show again</Button>
          : <Button size="sm" variant="subtle" disabled={busy} onClick={() => { const r = askReason(); if (r) void act(() => moderate(t.id, null, "hide", { reason: r }), "Hidden."); }}>Hide</Button>}
        {t.flags.some((f) => f.reply_id == null) && <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(() => moderate(t.id, null, "dismiss"), "Report dismissed.")}>Dismiss report</Button>}
        <Input className="h-8 w-56 text-[12px]" aria-label="Reason for hiding" placeholder="Reason (for hiding)" value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Select className="h-8 text-[12px]" aria-label="Move to category" value={cat} onChange={(e) => setCat(Number(e.target.value))}>
          {home.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <Button size="sm" variant="subtle" disabled={busy || cat === t.category_id} onClick={() => act(() => moderate(t.id, null, "move", { category: cat }), "Moved.")}>Move</Button>
        <Input className="h-8 w-48 text-[12px]" aria-label="Tags" value={tags} onChange={(e) => setTags(e.target.value)} />
        {home.space.university && home.campuses.map((c) => (
          <label key={c.id} className="flex items-center gap-1"><input type="checkbox" checked={campuses.includes(c.id)} onChange={(e) => setCampuses((x) => (e.target.checked ? [...x, c.id] : x.filter((y) => y !== c.id)))} />{c.name}</label>
        ))}
        <Button size="sm" variant="subtle" disabled={busy} onClick={() => act(() => moderate(t.id, null, "retag", { tags: tags.split(/[,\s]+/).filter(Boolean).slice(0, 5), campuses }), "Tags changed.")}>Save tags</Button>
      </div>
    </div>
  );
}
