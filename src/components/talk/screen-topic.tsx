"use client";
// A topic (design view "topic"): the opening post, the solution box, the topic map, replies, the composer; report,
// moderate, move, remove, edit, delete and earlier versions.
import { useEffect, useState } from "react";
import { Ic } from "@/components/talk/icons";
import { Av, Empty, MsgBox, Modal, Sq, ago, catColor, day, spaceColor, useLayer, useToast } from "@/components/talk/ui";
import { AttCard, EmbedCard, PostText } from "@/components/talk/embeds";
import { Composer } from "@/components/talk/composer";
import { L, useTalk } from "@/components/talk/app";
import { fromTokens, toTokens } from "@/components/talk/mention-box";
import {
  acceptReply, bookmark, deletePost, editPost, flag, follow, markRead, moderate, postHistory, removeAttachment, replyX, threadExtras, viewThread, vote,
  type Extras, type ThreadView, type Version,
} from "@/lib/talk-live";

type Post = { id: string; reply: number | null; who: string; role: string; campus: string | null; at: string; body: string; edited: boolean; deleted: boolean; hidden: boolean;
  hiddenReason: string | null; likes: number; liked: boolean; mine: boolean; sol: boolean; canEdit: boolean; canDelete: boolean; hasHistory: boolean };

export function TopicScreen({ id }: { id: number }) {
  const ctx = useTalk();
  const toast = useToast();
  const layer = useLayer();
  const [t, setT] = useState<ThreadView & { room?: { id: number; name: string; kind: string } | null; until?: string | null; bookmarked?: boolean; views?: number } | null>(null);
  const [ex, setEx] = useState<Extras | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const load = () => {
    viewThread(id).then((r) => (r.ok ? setT(r.data as never) : setErr(r.error)));
    threadExtras(id).then((r) => r.ok && setEx(r.data));
  };
  useEffect(() => { load(); markRead(id); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <div className="topic in"><MsgBox type="err" lead="Couldn’t open this topic." detail={err} /></div>;
  if (!t) return <div className="topic in" aria-busy="true"><div className="skel" style={{ height: 32, width: "60%", margin: "40px 0 16px" }} /><div className="skel" style={{ height: 14, width: "30%" }} /></div>;

  const opening: Post = { id: "p0", reply: null, who: t.author, role: t.author_role, campus: t.author_campus, at: t.created_at, body: t.body, edited: !!t.edited_at, deleted: t.deleted,
    hidden: t.hidden, hiddenReason: t.hidden_reason, likes: t.upvotes, liked: t.voted, mine: t.mine, sol: false, canEdit: t.can_edit, canDelete: t.can_delete, hasHistory: t.has_history };
  const replies: Post[] = [...t.replies].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((r) => ({
    id: `p${r.id}`, reply: r.id, who: r.author, role: r.author_role, campus: r.author_campus, at: r.created_at, body: r.body, edited: !!r.edited_at, deleted: r.deleted,
    hidden: r.hidden, hiddenReason: r.hidden_reason, likes: r.upvotes, liked: r.voted, mine: r.mine, sol: r.accepted, canEdit: r.can_edit, canDelete: r.can_delete, hasHistory: r.has_history,
  }));
  const accepted = replies.find((r) => r.sol);
  const people = [t.author, ...[...new Set(t.replies.filter((r) => !r.deleted && !r.hidden).map((r) => r.author))].filter((n) => n !== t.author)].slice(0, 5);
  const last = t.replies.length ? t.replies.reduce((a, b) => (a.created_at > b.created_at ? a : b)).created_at : null;
  const groups = ex?.groups ?? {};
  const act = async (p: Promise<{ ok: boolean; error?: string }>, done?: string) => {
    const r = await p;
    if (!r.ok) { toast((r as { error: string }).error, { type: "err" }); return false; }
    if (done) toast(done); load(); return true;
  };

  const report = (reply: number | null) => {
    const R = ["It is rude or unkind", "It is spam or an advert", "It shares answers to graded work", "Something else"];
    let choice = R[0], more = "";
    layer.open(
      <Modal title="Report this post" foot={<>
        <span className="ter" style={{ fontSize: 13 }}>Only moderators see who reported.</span>
        <button className="btn ghost" style={{ marginLeft: "auto" }} onClick={layer.close}>Cancel</button>
        <button className="btn danger" onClick={async () => { layer.close(); if (await act(flag(t.id, reply, more.trim() ? `${choice}: ${more.trim()}` : choice))) toast("Reported to the moderators.", { type: "info" }); }}>
          <Ic k="flag" s={16} />Report</button></>}>
        {R.map((x, i) => (
          <label key={x} className="setrow" style={{ cursor: "pointer" }}>
            <input type="radio" name="r" defaultChecked={i === 0} onChange={() => { choice = x; }} style={{ accentColor: "#f1f1f1", width: 18, height: 18 }} />
            <span className="t"><b>{x}</b></span>
          </label>
        ))}
        <label className="lbl2">Tell the moderators more (optional)</label>
        <textarea className="field" style={{ minHeight: 72 }} onChange={(e) => { more = e.target.value; }} />
      </Modal>);
  };
  const removeDlg = (reply: number | null) => {
    let reason = "";
    layer.open(
      <Modal title={reply ? "Remove this reply?" : "Remove this topic?"} foot={<>
        <button className="btn ghost" style={{ marginLeft: "auto" }} onClick={layer.close}>Cancel</button>
        <button className="btn danger" onClick={async () => { if (reason.trim().length < 3) { toast("Give the reason (the writer sees it).", { type: "warn" }); return; } layer.close(); await act(moderate(t.id, reply, "hide", { reason }), "Removed."); }}>
          <Ic k="trash" s={16} />Remove</button></>}>
        <p className="sec" style={{ margin: "0 0 10px" }}>The writer sees the reason. Moderators can still read it and show it again.</p>
        <label className="lbl2" style={{ marginTop: 0 }}>Reason <span style={{ color: "var(--danger)" }}>*</span></label>
        <input className="field" placeholder="Reason" onChange={(e) => { reason = e.target.value; }} autoFocus />
      </Modal>);
  };
  const moveDlg = () => {
    let to = t.category_id;
    layer.open(
      <Modal title="Move topic" foot={<>
        <button className="btn ghost" style={{ marginLeft: "auto" }} onClick={layer.close}>Cancel</button>
        <button className="btn pri" onClick={async () => { layer.close(); await act(moderate(t.id, null, "move", { category: to }), "Moved."); }}>Move</button></>}>
        <MovePick initial={t.category_id} onPick={(c) => { to = c; }} />
      </Modal>);
  };
  const confirmDelete = (p: Post) => layer.open(
    <Modal alert title={p.reply ? "Delete your reply?" : "Delete your topic?"} foot={<>
      <button className="btn ghost" style={{ marginLeft: "auto" }} onClick={layer.close}>Cancel</button>
      <button className="btn danger" onClick={async () => { layer.close(); await act(deletePost(p.reply ? null : t.id, p.reply), "Deleted."); }}><Ic k="trash" s={16} />Delete</button></>}>
      <p className="sec" style={{ margin: 0 }}>It shows as deleted; replies from others stay.</p>
    </Modal>);
  const history = (p: Post) => {
    postHistory(t.id, p.reply).then((r) => layer.open(
      <Modal title="Earlier versions" wide>
        {!r.ok ? <p className="sec">{r.error}</p> : r.data.length === 0 ? <p className="sec">No earlier versions.</p> : r.data.map((v: Version, i) => (
          <div key={i} className="setrow" style={{ display: "block" }}><div className="ter" style={{ fontSize: 13 }}>{v.kind === "delete" ? "Deleted" : "Edited"} by {v.by_name} · {ago(v.at)}</div>
            {v.title && <b>{v.title}</b>}<PostText text={v.body} people={t.people} groups={groups} /></div>))}
      </Modal>));
  };
  const menu = (e: React.MouseEvent, p: Post) => {
    e.stopPropagation();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const mod = t.can_moderate;
    const go = (f: () => void) => () => { layer.close(); f(); };
    layer.open(
      <div className="panel menu" style={{ width: 230, padding: 6, top: r.bottom + 6, left: Math.min(r.left, window.innerWidth - 242), right: "auto" }} role="menu">
        {!p.reply && <button className="opt" onClick={go(() => act(bookmark(t.id, !t.bookmarked), t.bookmarked ? "Bookmark removed." : "Bookmarked."))}><Ic k="bookmark" s={18} />{t.bookmarked ? "Remove bookmark" : "Bookmark"}</button>}
        {!p.reply && <button className="opt" onClick={go(() => act(follow(t.id, !t.following), t.following ? "Not following." : "Following: you are told of new replies."))}><Ic k="bell" s={18} />{t.following ? "Stop following" : "Follow"}</button>}
        {p.canEdit && <button className="opt" onClick={go(() => setEditing(p.id))}><Ic k="pencil" s={18} />Edit</button>}
        {p.hasHistory && <button className="opt" onClick={go(() => history(p))}><Ic k="clock" s={18} />Earlier versions</button>}
        {mod ? (
          <>
            <hr /><div className="ph">Moderator</div>
            {!p.reply && <button className="opt" onClick={go(() => act(moderate(t.id, null, t.pinned ? "unpin" : "pin"), t.pinned ? "Unpinned." : "Pinned to the top."))}><Ic k="pin" s={18} />{t.pinned ? "Unpin" : "Pin"}</button>}
            {!p.reply && <button className="opt" onClick={go(() => act(moderate(t.id, null, t.locked ? "unlock" : "lock"), t.locked ? "Open for replies." : "Closed: no new replies."))}><Ic k="lock" s={18} />{t.locked ? "Open" : "Close"}</button>}
            {!p.reply && <button className="opt" onClick={go(moveDlg)}><Ic k="move" s={18} />Move</button>}
            {p.hidden ? <button className="opt" onClick={go(() => act(moderate(t.id, p.reply, "unhide"), "Shown again."))}><Ic k="eye" s={18} />Show again</button>
              : <button className="opt danger" onClick={go(() => removeDlg(p.reply))}><Ic k="trash" s={18} />Remove</button>}
          </>
        ) : p.canDelete ? <button className="opt danger" onClick={go(() => confirmDelete(p))}><Ic k="trash" s={18} />Delete</button> : null}
      </div>, "panel");
  };
  const share = (p: Post) => { navigator.clipboard?.writeText(`${window.location.origin}/t/${t.id}${p.reply ? `#${p.id}` : ""}`); toast("Link copied."); };

  const renderPost = (p: Post) => {
    const embeds = p.reply ? ex?.replies[String(p.reply)] ?? [] : ex?.embeds ?? [];
    const atts = (ex?.atts ?? []).filter((a) => (a.reply ?? null) === p.reply);
    return (
      <div className="post" id={p.id} key={p.id}>
        <button aria-label={p.who}><Av n={p.who} s={40} /></button>
        <div>
          <div className="who">
            <b>{p.who}</b><span className="r">{[p.role, p.campus].filter(Boolean).join(" · ")}</span>
            {p.sol && <span className="sol"><Ic k="solved" s={15} />Solution</span>}
            <span className="w">{p.edited && <span className="edited" title="Edited">edited · </span>}{ago(p.at)}</span>
          </div>
          {p.deleted ? <div className="txt deleted">This post was deleted by its writer.</div>
            : editing === p.id ? <EditBox p={p} title={p.reply ? null : t.title} people={t.people} onCancel={() => setEditing(null)}
                onSave={async (title, body) => { if (await act(editPost(p.reply ? null : t.id, p.reply, title, body), "Saved.")) setEditing(null); }} />
            : <>
                {p.hidden && <div className="inline-msg" style={{ margin: "8px 0" }}><span style={{ color: "#f2c744", display: "inline-grid" }}><Ic k="warn" s={18} /></span><span><b>Hidden by a moderator.</b> {p.hiddenReason}</span></div>}
                <PostText text={p.body} people={t.people} groups={groups} />
                {embeds.map((e) => <EmbedCard key={e.url} e={e} />)}
                {atts.map((a) => <AttCard key={a.id} a={a} onRemove={a.can_remove ? () => act(removeAttachment(a.id!, a.can_remove && !p.mine ? "Removed by a moderator" : null), "Removed.") : undefined} />)}
              </>}
          {!p.deleted && editing !== p.id && (
            <div className="acts">
              <button className={`btn${p.liked ? " liked" : ""}`} aria-pressed={p.liked} aria-label="Like" disabled={!t.can_vote || p.mine}
                onClick={() => act(vote(p.reply ? null : t.id, p.reply))}><Ic k="heart" s={18} />{p.likes > 0 && <span>{p.likes}</span>}</button>
              {p.reply && t.can_accept && (p.sol
                ? <button className="btn on" style={{ color: "var(--ok)" }} onClick={() => act(acceptReply(p.reply!), "Solution cleared.")}><Ic k="solved" s={18} />Solution</button>
                : <button className="btn" onClick={() => act(acceptReply(p.reply!), "Marked as the solution.")}><Ic k="solved" s={18} />Mark as solution</button>)}
              <button className="btn" aria-label="Share" onClick={() => share(p)}><Ic k="link" s={18} /></button>
              {!p.mine && <button className="btn" aria-label="Report" onClick={() => report(p.reply)}><Ic k="flag" s={18} /></button>}
              <button className="btn" aria-label="More" onClick={(e) => menu(e, p)}><Ic k="more" s={18} /></button>
              {t.can_reply && <button className="btn" onClick={() => (document.querySelector(".tk .topic > .composer textarea") as HTMLTextAreaElement | null)?.focus()}><Ic k="reply" s={18} />Reply</button>}
            </div>
          )}
        </div>
      </div>
    );
  };

  const room = t.room;
  return (
    <article className="topic in">
      {room ? <L to={{ v: "space", id: room.id }} className="btn ghost sm crumb" style={{ marginLeft: -12 }}><Ic k="back" s={18} />{room.name}</L>
        : <L to="/" className="btn ghost sm crumb" style={{ marginLeft: -12 }}><Ic k="back" s={18} />All topics</L>}
      <h1>{t.title}{t.accepted_reply_id && <> <span className="ok" style={{ display: "inline-block", verticalAlign: -2 }}><Ic k="solved" s={24} /></span></>}</h1>
      <div className="meta" style={{ fontSize: 14 }}>
        <span className="cat"><Sq c={catColor(t.category, t.category_id)} />{t.category}</span>
        {room && <span className="cat"><Sq c={spaceColor(room.kind)} />{room.name}</span>}
        {t.tags.filter((g) => g.campus_id == null).map((g) => <span key={g.id} className="tg">#{g.name}</span>)}
        {t.tags.filter((g) => g.campus_id != null).map((g) => <span key={g.id} className="tg">{g.name}</span>)}
        {t.pinned && <span className="tg">Pinned</span>}{t.locked && <span className="tg">Closed</span>}
      </div>
      {renderPost(opening)}
      {accepted && (
        <div className="solution">
          <div className="h"><Ic k="solved" s={18} />Solution <span>by {accepted.who}</span></div>
          <p>{accepted.body.replace(/@\[(sf|st):(\d+)\]/g, (_m, k, n) => "@" + (t.people[`${k}:${n}`] ?? "someone")).replace(/@\[g:[a-z]+:\d+\]/g, "@group")}</p>
          <a href={`#${accepted.id}`} onClick={(e) => { e.preventDefault(); document.getElementById(accepted.id)?.scrollIntoView({ behavior: "smooth" }); }} style={{ fontSize: 13, fontWeight: 500 }}>Go to the answer</a>
        </div>
      )}
      <div className="tmap">
        <span><b>{ago(t.created_at)}</b>Created</span>
        <span><b>{last ? ago(last) : "—"}</b>Last reply</span>
        <span><b>{t.replies.length}</b>Replies</span>
        <span><b>{t.views ?? 0}</b>Views</span>
        <span style={{ display: "flex", gap: 4, marginLeft: "auto" }}>
          <button className={`btn sm on${t.bookmarked ? " pri" : ""}`} onClick={() => act(bookmark(t.id, !t.bookmarked), t.bookmarked ? "Bookmark removed." : "Bookmarked.")}><Ic k="bookmark" s={16} />Bookmark</button>
          <button className={`btn sm${t.following ? " pri" : ""}`} onClick={() => act(follow(t.id, !t.following), t.following ? "Not following." : "Following: you are told of new replies.")}><Ic k="bell" s={16} />Follow</button>
          <button className="btn sm" aria-label="Share" onClick={() => share(opening)}><Ic k="share" s={16} /></button>
        </span>
        <span className="avs wide-cell">{people.map((n) => <Av key={n} n={n} s={26} />)}</span>
      </div>
      {replies.length === 0 && t.answers && <Empty t="No answers yet." sub={t.can_reply ? "Be the first to help." : undefined} />}
      {replies.map(renderPost)}
      {t.until ? (
        <div style={{ marginTop: 24 }}><MsgBox type="info" lead="Read-only for you." detail={`You moved to another section on ${day(t.until)}. You see everything up to then.`} /></div>
      ) : t.locked ? (
        <div style={{ marginTop: 24 }}><MsgBox type="warn" lead="Closed." detail="This topic is closed to new replies." /></div>
      ) : t.can_reply ? (
        <Composer room={room?.id ?? null} send={async (body, embeds, atts) => {
          const r = await replyX(t.id, body, embeds, atts);
          if (!r.ok) return r;
          toast("Replied."); load(); return { ok: true };
        }} />
      ) : null}
      {ctx.route.v === "topic" && null}
    </article>
  );
}

function MovePick({ initial, onPick }: { initial: number; onPick: (c: number) => void }) {
  const { home } = useTalk();
  const [sel, setSel] = useState(initial);
  return (
    <div className="space-pick">
      {home.categories.map((c) => (
        <button key={c.id} className={`opt pop-opt${sel === c.id ? " hl" : ""}`} style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 44, padding: "0 12px" }}
          onClick={() => { setSel(c.id); onPick(c.id); }}>
          <Sq c={catColor(c.name, c.id)} s={12} />{c.name}{sel === c.id && <span style={{ marginLeft: "auto" }}><Ic k="check" s={18} /></span>}
        </button>
      ))}
    </div>
  );
}

function EditBox({ p, title, people, onSave, onCancel }: { p: Post; title: string | null; people: Record<string, string>; onSave: (title: string | null, body: string) => void; onCancel: () => void }) {
  const init = fromTokens(p.body, people);
  const [tt, setTt] = useState(title ?? "");
  const [body, setBody] = useState(init.text);
  return (
    <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
      {title !== null && <input className="field" value={tt} onChange={(e) => setTt(e.target.value)} aria-label="Title" />}
      <textarea className="field" style={{ minHeight: 120 }} value={body} onChange={(e) => setBody(e.target.value)} aria-label="Text" />
      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn pri sm" onClick={() => onSave(title !== null ? tt : null, toTokens(body, init.picked))}><Ic k="check" s={16} />Save</button>
        <button className="btn ghost sm" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
