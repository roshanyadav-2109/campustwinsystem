"use client";
// One TALK thread (approved patterns, 24 Dec 2026): what it is about in blocks, then the post and its replies as a conversation with
// the accepted answer first, and the reply box last. A moderator's steps for the whole thread stand in one side panel.
import { useCallback, useEffect, useRef, useState } from "react";
import { Btn, Fld, Input, Note, PageHead, Select } from "@/ui/parts";
import { Checkbox, ConfirmDialog, Icon, Sign, StateButton } from "@/ui/kit";
import { FactBlocks, None, PanelButton } from "@/components/student/record-list";
import { Thread, type Post } from "@/components/student/thread";
import { AskButton } from "@/components/student/ask-button";
import { talkHome, viewThread, postReply, acceptReply, vote, moderate, flag, follow, editPost, deletePost, postHistory, markRead, talkPath,
  type Home, type ThreadView, type Version } from "@/lib/talk-live";
import { MentionBox, fromTokens, toTokens, type Picked } from "@/components/talk/mention-box";
import { useLive } from "@/lib/live";
import { Body, when, type Msg } from "@/components/talk/talk";

type Act = (fn: () => Promise<{ ok: boolean; error?: string }>, done: string) => Promise<boolean>;
type Ask = { what: "report" | "hide"; reply: number | null };
const say = (m: Msg) => m && <Note ok={m.ok}>{m.text}</Note>;
const DELETED = "This post was deleted by its author.";

export function TalkThread({ id }: { id: number }) {
  const [home, setHome] = useState<Home | null>(null);
  const [t, setT] = useState<ThreadView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [reply, setReply] = useState("");
  const picked = useRef<Picked>(new Map());
  const [editing, setEditing] = useState<number | "thread" | null>(null);
  const [more, setMore] = useState<number | "thread" | null>(null); // the post whose rarer steps are shown
  const [ask, setAsk] = useState<Ask | null>(null);
  const [busy, setBusy] = useState(false);
  const reload = useCallback(async () => {
    const r = await viewThread(id);
    if (!r.ok) { setErr(r.error); return; }
    setErr(null);
    setT(r.data);
    void markRead(id);
  }, [id]);
  useEffect(() => {
    let live = true;
    (async () => {
      const [h] = await Promise.all([talkHome(), reload()]);
      if (live && h.ok) setHome(h.data);
    })();
    return () => { live = false; };
  }, [reload]);
  // new replies while the thread is open: at once by live signal ("talk:<id>"), with a slow safety check; every 30 s when
  // live is not working
  const liveOn = useLive([`talk:${id}`], () => { if (document.visibilityState === "visible") void reload(); });
  useEffect(() => {
    const tick = setInterval(() => { if (document.visibilityState === "visible") void reload(); }, liveOn ? 300000 : 30000);
    return () => clearInterval(tick);
  }, [reload, liveOn]);
  const act: Act = async (fn, done) => {
    setBusy(true); setMsg(null);
    const r = await fn();
    setBusy(false);
    setMsg(r.ok ? { ok: true, text: done } : { ok: false, text: r.error ?? "That did not work. Try again." });
    if (r.ok) await reload();
    return r.ok;
  };
  const back = { href: talkPath.home(), label: home?.space.name ?? "TALK" };
  if (err || !t) return <div><PageHead title={home?.space.name ?? "TALK"} back={back} />{err ? <Note ok={false}>{err}</Note> : <p role="status">Opening</p>}</div>;

  const open = (a: Ask) => { setMsg(null); setAsk(a); };
  const gone = () => { setMsg({ ok: true, text: "Deleted." }); void reload(); };
  const small = (label: string, fn: () => void, on?: boolean) => <Btn size={28} className="bg-white!" aria-pressed={on} disabled={busy} onClick={fn}>{on && <Icon name="check" size={14} />}{label}</Btn>;
  const people = (n: number) => `${n} ${n === 1 ? "upvote" : "upvotes"}`;
  const role = (p: { author_role: string; author_campus: string | null }) => <span className="text-[13px]">{p.author_role}{p.author_campus ? `, ${p.author_campus}` : ""}</span>;
  const at = (p: { created_at: string; edited_at: string | null; deleted: boolean }) => `${when(p.created_at)}${p.edited_at && !p.deleted ? `, edited ${when(p.edited_at)}` : ""}`;
  const hiddenLine = (p: { hidden: boolean; hidden_reason: string | null }) => p.hidden && <p className="kc-warn"><Icon name="warning-circle" size={18} />Hidden by a moderator{p.hidden_reason ? `: ${p.hidden_reason}` : ""}</p>;
  const reported = (r: number | null) => t.flags.filter((f) => f.reply_id === r);
  const reportedLine = (r: number | null) => t.can_moderate && reported(r).length > 0 && (
    <div className="flex flex-wrap items-center gap-2"><p className="kc-warn"><Icon name="warning-circle" size={18} /><span>Reported: {reported(r).map((f) => f.reason).join("; ")}</span></p>
      {small("Dismiss report", () => void act(() => moderate(r == null ? t.id : null, r, "dismiss"), "Report dismissed."))}</div>
  );

  const posts: Post[] = [
    { id: "thread", name: t.author, at: at(t), mark: role(t),
      body: t.deleted ? DELETED : editing === "thread"
        ? <EditBox title={t.title} body={t.body} people={t.people} busy={busy} onCancel={() => setEditing(null)} onSave={async (title, body) => { if (await act(() => editPost(t.id, null, title, body), "Saved.")) setEditing(null); }} />
        : <Body text={t.body} people={t.people} />,
      after: (
        <div className="mt-3 space-y-3">
          {hiddenLine(t)}{reportedLine(null)}
          <div className="flex flex-wrap items-center gap-1">
            {!t.mine && t.can_vote ? small(`Upvote, ${t.upvotes}`, () => void act(() => vote(t.id, null), t.voted ? "Upvote taken back." : "Upvoted."), t.voted) : <span className="mr-2 text-[13px]">{people(t.upvotes)}</span>}
            {t.can_edit && editing !== "thread" && small("Edit", () => setEditing("thread"))}
            {t.can_delete && <AskButton size={28} kind="danger" icon="trash" className="bg-white!" label="Delete" ask="Delete your thread?" disabled={busy} act={() => deletePost(t.id, null)} after={gone}>Its replies stay.</AskButton>}
            {!t.mine && <Btn size={28} kind="quiet" disabled={busy} onClick={() => open({ what: "report", reply: null })}>Report</Btn>}
            {t.has_history && <Versions thread={t.id} reply={null} />}
          </div>
          {t.mine && !t.can_edit && !t.deleted && !t.locked && <p className="text-[13px]">Posts can be edited for {t.edit_hours} hours after they are written.</p>}
        </div>
      ) },
    ...t.replies.map((r): Post => {
      const rare = !r.mine || t.can_moderate || r.has_history;
      return {
        id: r.id, name: r.author, at: at(r), reply: true,
        mark: <>{role(r)}{r.accepted && <span className="kc-word"><Sign kind="ok" size={18} />Accepted answer</span>}</>,
        body: r.deleted ? DELETED : editing === r.id
          ? <EditBox title={null} body={r.body} people={t.people} busy={busy} onCancel={() => setEditing(null)} onSave={async (_t, body) => { if (await act(() => editPost(null, r.id, null, body), "Saved.")) setEditing(null); }} />
          : <Body text={r.body} people={t.people} />,
        after: (
          <div className="mt-3 space-y-3 empty:hidden">
            {hiddenLine(r)}
            {!r.deleted && <>
              {reportedLine(r.id)}
              <div className="flex flex-wrap items-center gap-1">
                {!r.mine && t.can_vote ? small(`Upvote, ${r.upvotes}`, () => void act(() => vote(null, r.id), r.voted ? "Upvote taken back." : "Upvoted."), r.voted) : <span className="mr-2 text-[13px]">{people(r.upvotes)}</span>}
                {t.can_accept && !r.hidden && small(r.accepted ? "Not the answer" : "Mark as the answer", () => void act(() => acceptReply(r.id), r.accepted ? "No longer the answer." : "Marked as the answer."))}
                {r.can_edit && editing !== r.id && small("Edit", () => setEditing(r.id))}
                {r.can_delete && <AskButton size={28} kind="danger" icon="trash" className="bg-white!" label="Delete" name="Delete your reply" ask="Delete your reply?" disabled={busy} act={() => deletePost(null, r.id)} after={gone} />}
                {rare && more !== r.id && <Btn size={28} kind="quiet" aria-expanded={false} onClick={() => setMore(r.id)}>More</Btn>}
                {rare && more === r.id && <>
                  {t.can_moderate && (r.hidden ? small("Show again", () => void act(() => moderate(null, r.id, "unhide"), "Shown again.")) : small("Hide", () => open({ what: "hide", reply: r.id })))}
                  {!r.mine && small("Report", () => open({ what: "report", reply: r.id }))}
                  {r.has_history && <Versions thread={t.id} reply={r.id} />}
                </>}
              </div>
            </>}
          </div>
        ),
      };
    }),
  ];

  return (
    <div>
      <PageHead title={t.deleted ? "Deleted thread" : t.title} back={back}>
        <Btn aria-pressed={t.following} disabled={busy} onClick={() => void act(() => follow(t.id, !t.following), t.following ? "You no longer follow this thread." : "Following. You are told of new replies.")}>{t.following && <Icon name="check" size={14} />}{t.following ? "Following" : "Follow"}</Btn>
        {t.can_moderate && home && <PanelButton kind="secondary" icon="settings" label="Manage this thread"><Manage t={t} home={home} busy={busy} act={act} msg={msg} hide={() => open({ what: "hide", reply: null })} /></PanelButton>}
      </PageHead>
      <FactBlocks facts={[["Category", t.category], ["Campus", t.tags.filter((g) => g.campus_id != null).map((g) => g.name).join(", ")], ["Tags", t.tags.filter((g) => g.campus_id == null).map((g) => g.name).join(", ")],
        ["Replies", String(t.replies.length)], ["Status", [t.pinned && "Pinned", t.locked ? "Locked, no new replies" : t.accepted_reply_id ? "Answered" : null].filter(Boolean).join(", ")]]} />
      <div className="max-w-[820px] space-y-5">
        <Thread posts={posts} />
        {!ask && say(msg)}
        {t.can_reply ? (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void (async () => { if (await act(() => postReply(t.id, toTokens(reply, picked.current)), "Replied.")) setReply(""); })(); }}>
            <Fld label="Your reply" hint="Type @ and a name to mention someone. Your name is shown."><MentionBox className="min-h-24" label="Your reply" value={reply} onChange={setReply} picked={picked} /></Fld>
            <StateButton type="submit" state={busy ? "working" : "ready"} ready="Reply" working="Sending" done="Sent" disabled={!reply.trim()} />
          </form>
        ) : t.locked && <None>This thread is locked.</None>}
      </div>
      {ask && <Why key={`${ask.what}${ask.reply}`} ask={ask} busy={busy} msg={msg} close={() => setAsk(null)}
        send={async (why) => { if (await (ask.what === "report" ? act(() => flag(t.id, ask.reply, why), "Reported to the moderators.") : act(() => moderate(ask.reply == null ? t.id : null, ask.reply, "hide", { reason: why }), "Hidden."))) setAsk(null); }} />}
    </div>
  );
}

/** Reporting and hiding both need a reason, so it is asked for first. */
function Why({ ask, busy, msg, send, close }: { ask: Ask; busy: boolean; msg: Msg; send: (why: string) => void; close: () => void }) {
  const [why, setWhy] = useState("");
  const [short, setShort] = useState(false);
  const hide = ask.what === "hide", what = ask.reply == null ? "post" : "reply";
  const go = () => { const x = why.trim(); if (x.length < (hide ? 3 : 1)) { setShort(true); return; } setShort(false); send(x); };
  return (
    <ConfirmDialog open onClose={close} onConfirm={go} busy={busy} title={hide ? `Hide this ${what}?` : `Report this ${what}?`} confirm={hide ? "Hide" : "Report"} keep={hide ? "Keep it" : "Cancel"} error={short ? (hide ? "Write the reason first." : "Write what is wrong first.") : msg && !msg.ok ? msg.text : null}>
      <Fld label={hide ? "Reason, the writer sees it" : "What is wrong with it?"} htmlFor="tk-why"><Input id="tk-why" required maxLength={300} value={why} onChange={(e) => { setWhy(e.target.value); setShort(false); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (!busy) go(); } }} /></Fld>
    </ConfirmDialog>
  );
}

// A moderator's steps for the whole thread: pin, lock, hide, move, tags.
function Manage({ t, home, busy, act, msg, hide }: { t: ThreadView; home: Home; busy: boolean; act: Act; msg: Msg; hide: () => void }) {
  const [cat, setCat] = useState<number>(t.category_id);
  const [tags, setTags] = useState(t.tags.filter((g) => g.campus_id == null).map((g) => g.name).join(", "));
  const [campuses, setCampuses] = useState<number[]>(t.tags.filter((g) => g.campus_id != null).map((g) => g.campus_id!));
  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-wrap gap-2">
        <Btn disabled={busy} onClick={() => void act(() => moderate(t.id, null, t.pinned ? "unpin" : "pin"), t.pinned ? "Unpinned." : "Pinned.")}>{t.pinned ? "Unpin" : "Pin to the top"}</Btn>
        <Btn disabled={busy} onClick={() => void act(() => moderate(t.id, null, t.locked ? "unlock" : "lock"), t.locked ? "Unlocked." : "Locked.")}>{t.locked ? "Unlock" : "Lock"}</Btn>
        {t.hidden ? <Btn disabled={busy} onClick={() => void act(() => moderate(t.id, null, "unhide"), "Shown again.")}>Show again</Btn> : <Btn disabled={busy} onClick={hide}>Hide</Btn>}
      </div>
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void act(() => moderate(t.id, null, "move", { category: cat }), "Moved."); }}>
        <Fld label="Category" htmlFor="tk-cat"><Select id="tk-cat" value={cat} onChange={(e) => setCat(Number(e.target.value))}>{home.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Fld>
        <Btn type="submit" className="self-start" disabled={busy || cat === t.category_id}>Move</Btn>
      </form>
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void act(() => moderate(t.id, null, "retag", { tags: tags.split(/[,\s]+/).filter(Boolean).slice(0, 5), campuses }), "Tags changed."); }}>
        <Fld label="Tags" htmlFor="tk-tags" hint="Up to 5"><Input id="tk-tags" value={tags} onChange={(e) => setTags(e.target.value)} /></Fld>
        {home.space.university && <fieldset><legend className="mb-1 font-semibold">Campuses</legend>{home.campuses.map((c) => <Checkbox key={c.id} label={c.name} checked={campuses.includes(c.id)} onChange={(e) => setCampuses((x) => (e.target.checked ? [...x, c.id] : x.filter((y) => y !== c.id)))} />)}</fieldset>}
        <Btn type="submit" className="self-start" disabled={busy}>Save tags</Btn>
      </form>
      {say(msg)}
    </div>
  );
}

// Editing a post in place (a thread's title and text, or a reply's text), with @mentions kept.
function EditBox({ title, body, people, busy, onSave, onCancel }: {
  title: string | null; body: string; people: Record<string, string>; busy: boolean;
  onSave: (title: string | null, body: string) => Promise<void>; onCancel: () => void;
}) {
  const [start] = useState(() => fromTokens(body, people));
  const [text, setText] = useState(start.text);
  const [head, setHead] = useState(title ?? "");
  const picked = useRef<Picked>(start.picked);
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void onSave(title !== null ? head : null, toTokens(text, picked.current)); }}>
      {title !== null && <Fld label="Title" htmlFor="tk-title"><Input id="tk-title" required minLength={3} maxLength={160} value={head} onChange={(e) => setHead(e.target.value)} /></Fld>}
      <MentionBox className="min-h-24" label="Edit the post" value={text} onChange={setText} picked={picked} />
      <div className="flex items-center gap-2">
        <Btn type="submit" className="bg-white!" disabled={busy || !text.trim() || (title !== null && head.trim().length < 3)}>Save</Btn>
        <Btn kind="quiet" disabled={busy} onClick={onCancel}>Cancel</Btn>
      </div>
    </form>
  );
}

// Earlier versions of a post, for its moderators, at the side.
const Versions = ({ thread, reply }: { thread: number; reply: number | null }) => <PanelButton kind="quiet" size={28} label="Earlier versions"><VersionList thread={thread} reply={reply} /></PanelButton>;
function VersionList({ thread, reply }: { thread: number; reply: number | null }) {
  const [list, setList] = useState<Version[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    postHistory(thread, reply).then((r) => { if (!live) return; if (r.ok) setList(r.data ?? []); else setErr(r.error); });
    return () => { live = false; };
  }, [thread, reply]);
  if (err) return <Note ok={false}>{err}</Note>;
  if (!list) return <p role="status">Opening</p>;
  if (!list.length) return <p>None.</p>;
  return (
    <ul className="space-y-3">{list.map((v, i) => (
      <li key={i} className="rounded-[8px] bg-panel px-4 py-3">
        <p className="text-[13px]">{v.kind === "delete" ? "Before it was deleted" : "Before an edit"} by {v.by_name}, {when(v.at)}</p>
        {v.title && <p className="mt-1 font-semibold">{v.title}</p>}
        <p className="mt-1 whitespace-pre-wrap break-words">{v.body}</p>
      </li>))}</ul>
  );
}
