"use client";
// Doubts: a part of every course space (owner, 26 Dec 2026; it was a page of its own, /dashboard/discuss). A student asks,
// anyone in the course answers, the asker or the teacher marks the answer that solved it. A doubt stays listed as waiting or
// answered, so nothing scrolls away. Replies to graded work can be held until a date. The rules are the database's (0227, 1080).
import { useCallback, useEffect, useRef, useState } from "react";
import { Ic } from "@/components/talk/icons";
import { Av, Empty, Modal, MsgBox, ago, day, useLayer, useToast } from "@/components/talk/ui";
import { L, useTalk } from "@/components/talk/app";
import { rpc, type SpaceView } from "@/lib/talk-live";
import type { ThreadRow, ThreadView } from "@/lib/board-live";
import { istInputToIso, istLong } from "@/lib/ist";

const NOT_NOW = "Something went wrong. Try again.";
const PAGE = 30;
type Like = { id: number; title: string; answered: boolean; reply_count: number };
const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
const when = (iso: string) => { const a = ago(iso); return a === "now" ? "just now" : /^\d+[mhd]$/.test(a) ? `${a} ago` : `on ${a}`; };
const staffRole = (r: string | undefined) => r === "teacher" || r === "lead" || r === "admin";

export function Doubts({ sp }: { sp: SpaceView }) {
  const d = sp.doubts!, layer = useLayer();
  const staff = staffRole(d.role);
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<ThreadRow[] | null>(null);
  const [more, setMore] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async (offset: number) => {
    const r = await rpc<ThreadRow[]>("course_threads", { p_semester: sp.semester_id, p_course: sp.course_id, p_filter: filter, p_week: null, p_tag: null, p_q: query || null, p_offset: offset }, "Couldn't load the doubts.");
    if (!r.ok) { setErr(r.error); return; }
    setErr(null); setMore(r.data.length === PAGE);
    setRows((old) => (offset ? [...(old ?? []), ...r.data] : r.data));
  }, [sp.semester_id, sp.course_id, filter, query]);
  useEffect(() => { let live = true; (async () => { if (live) await load(0); })(); return () => { live = false; }; }, [load]);
  const canAsk = d.open && !staff, ask = () => layer.open(<AskDoubt sp={sp} />);
  const chips = [["all", "All"], ["unanswered", "Waiting"], ["mine", staff ? "Asked by me" : "My doubts"], ...(staff ? [["flagged", "Reported"]] : [])].filter(([k]) => !(staff && k === "mine"));
  return (
    <>
      <div className="dbt-bar">
        <div className="chips">{chips.map(([k, l]) => <button key={k} className={`chip${filter === k ? " sel" : ""}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>)}</div>
        <form role="search" onSubmit={(e) => { e.preventDefault(); setQuery(q.trim()); }}>
          <input className="field" type="search" placeholder="Search doubts" aria-label="Search doubts" value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value) setQuery(""); }} />
        </form>
        {canAsk && <button className="btn pri" onClick={ask}><Ic k="plus" s={18} />Ask a doubt</button>}
      </div>
      {err && <div style={{ padding: "0 var(--edge)" }}><MsgBox type="err" lead="Couldn’t load the doubts." detail={err} /></div>}
      {rows && rows.length === 0 && !err && (
        <Empty t={query ? "No doubt matches this." : filter === "unanswered" ? "Nothing is waiting for an answer." : filter === "flagged" ? "Nothing reported." : filter === "mine" ? "You have not asked anything yet." : "No doubts yet."}
          sub={!query && filter === "all" ? staff ? "Students’ questions on this course come here." : "Stuck on something? Ask here. Your teacher and your classmates can answer." : undefined}
          btn={canAsk && !query && (filter === "all" || filter === "mine") ? <button className="btn pri" onClick={ask}>Ask a doubt</button> : undefined} />
      )}
      {!!rows?.length && (
        <div className="dbts">{rows.map((t) => (
          <L key={t.id} to={{ v: "doubt", id: t.id }} className="dbt">
            <Av n={t.author} s={32} />
            <span className="dbt-t"><b>{t.title}</b><span>{t.author} asked {when(t.created_at)}{t.section_only ? ", for one section" : ""}</span></span>
            <span className="dbt-s"><State t={t} /></span>
            <span className="dbt-n">{t.reply_count ? many(t.reply_count, "reply", "replies") : ""}</span>
          </L>
        ))}</div>
      )}
      {more && <div style={{ display: "flex", justifyContent: "flex-end", padding: "12px var(--edge) 32px" }}><button className="btn" onClick={() => load(rows?.length ?? 0)}>Show more</button></div>}
    </>
  );
}

function State({ t }: { t: ThreadRow }) {
  if (t.flags) return <span className="dbt-bad"><Ic k="flag" s={16} />Reported</span>;
  if (t.hidden) return <>Hidden by the teacher</>;
  if (t.accepted) return <span className="dbt-ok"><Ic k="solved" s={18} />Answered</span>;
  if (t.closed) return <>Closed</>;
  if (t.answered) return <>Teacher replied</>;
  return t.kind === "doubt" ? <span className="dbt-wait">Waiting for an answer</span> : <>{t.kind === "announcement" ? "Notice" : t.kind === "resource" ? "Study material" : "Discussion"}</>;
}

function AskDoubt({ sp }: { sp: SpaceView }) {
  const { go } = useTalk(), layer = useLayer();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [mine, setMine] = useState(false);
  const [like, setLike] = useState<Like[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    const t = setTimeout(async () => {
      const r = title.trim().length > 3 ? await rpc<Like[]>("similar_threads", { p_semester: sp.semester_id, p_course: sp.course_id, p_title: title }, "") : null;
      if (live) setLike(r?.ok ? r.data ?? [] : []);
    }, 500);
    return () => { live = false; clearTimeout(t); };
  }, [title, sp.semester_id, sp.course_id]);
  const send = async () => {
    setBusy(true); setErr(null);
    const r = await rpc<number>("post_thread", { p_semester: sp.semester_id, p_course: sp.course_id, p_title: title, p_body: body, p_kind: "doubt", p_week: null, p_tags: [], p_anonymous: false, p_section_only: mine }, "Couldn't post it.");
    setBusy(false);
    if (r.ok) { layer.close(); go({ v: "doubt", id: Number(r.data) }); } else setErr(r.error);
  };
  return (
    <Modal title={`Ask a doubt in ${sp.name}`} wide foot={<><button className="btn ghost" onClick={layer.close}>Cancel</button>
      <button className="btn pri" type="submit" form="dbt-ask" disabled={busy || title.trim().length < 3 || !body.trim()}>{busy ? "Posting" : "Post"}</button></>}>
      <form id="dbt-ask" className="dbt-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <label>Your doubt in one line<input className="field" autoFocus required minLength={3} maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Why do we need a foreign key?" /></label>
        {like.length > 0 && <div className="dbt-like"><span>Asked before?</span>{like.map((x) => <L key={x.id} to={{ v: "doubt", id: x.id }} onClick={layer.close}>{x.title}<small>{many(x.reply_count, "reply", "replies")}{x.answered ? ", answered" : ""}</small></L>)}</div>}
        <label>What you are stuck on, and what you tried<textarea className="field" required rows={6} maxLength={8000} value={body} onChange={(e) => setBody(e.target.value)} /></label>
        <label className="dbt-tick"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />Only my section can see it</label>
        {err && <MsgBox type="err" lead="Not posted." detail={err} />}
      </form>
    </Modal>
  );
}

/** One doubt, at /d/<id>. */
export function DoubtScreen({ id }: { id: number }) {
  const { spaces } = useTalk(), layer = useLayer(), toast = useToast();
  const [t, setT] = useState<ThreadView | null>(null);
  const [room, setRoom] = useState<number | null>(null);
  const [tas, setTas] = useState<number[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const load = useCallback(async () => {
    const r = await rpc<ThreadView>("thread_view", { p_thread: id }, "Couldn't open this doubt.");
    if (!r.ok) { setErr(r.error); return; }
    setT(r.data);
    if (r.data.can_moderate) { const x = await rpc<{ student_id: number }[]>("course_tas", { p_semester: r.data.semester_id, p_course: r.data.course_id }, ""); setTas(x.ok ? (x.data ?? []).map((y) => y.student_id) : []); }
  }, [id]);
  useEffect(() => {
    let live = true;
    (async () => { if (live) await load(); const p = await rpc<{ room: number | null }>("talk_doubt_place", { p_thread: id }, ""); if (live && p.ok) setRoom(p.data.room); })();
    return () => { live = false; };
  }, [id, load]);
  if (err) return <div className="in"><div className="pad"><MsgBox type="err" lead="Couldn’t open this doubt." detail={err} /></div></div>;
  if (!t) return <div className="in"><div className="pad"><div className="skel" style={{ height: 24, width: "55%" }} /><div className="skel" style={{ height: 14, width: "80%", marginTop: 18 }} /></div></div>;
  const act = async (name: string, args: Record<string, unknown>, done: string) => {
    setBusy(true);
    const r = await rpc<unknown>(name, args, NOT_NOW);
    setBusy(false);
    toast(r.ok ? done : r.error, r.ok ? undefined : { type: "err" });
    if (r.ok) await load();
    return r.ok;
  };
  const mod = (reply: number | null, action: string, done: string, extra: { reason?: string; until?: string | null } = {}) =>
    act("moderate_post", { p_thread: reply ? null : t.id, p_reply: reply, p_action: action, p_reason: extra.reason ?? null, p_until: extra.until ?? null }, done);
  const why = (title: string, label: string, send: (reason: string) => Promise<boolean>) => layer.open(<Reason title={title} label={label} send={send} />);
  const report = (reply: number | null) => why("Report to the teachers", "Report", (reason) => act("flag_post", { p_thread: t.id, p_reply: reply, p_reason: reason }, "Reported to the teachers."));
  const hide = (reply: number | null) => why(reply ? "Hide this reply" : "Hide this doubt", "Hide", (reason) => mod(reply, "hide", "Hidden.", { reason }));
  const helpful = (reply: number | null, n: number, voted: boolean, mine: boolean) => mine ? (n ? <span className="dbt-help">Helped {n}</span> : null)
    : <button className="btn ghost sm" aria-pressed={voted} disabled={busy} onClick={() => act("board_vote", reply ? { p_thread: null, p_reply: reply } : { p_thread: t.id, p_reply: null }, voted ? "Taken back." : "Marked as helpful.")}><Ic k="heart" s={16} />Helpful{n ? ` ${n}` : ""}</button>;
  const flags = (reply: number | null) => t.flags.filter((f) => f.reply_id === reply);
  const reported = (reply: number | null) => t.can_moderate && flags(reply).length > 0 && (
    <div className="dbt-flag"><Ic k="flag" s={16} /><span>Reported: {flags(reply).map((f) => f.reason).join("; ")}</span><button className="btn sm" disabled={busy} onClick={() => mod(reply, "dismiss", "Report dismissed.")}>Dismiss</button></div>);
  const name = spaces.find((s) => s.id === room)?.name ?? t.course;
  return (
    <div className="in dbt-one">
      {room ? <L to={`/s/${room}#doubts`} className="dbt-back"><Ic k="back" s={18} />{name}, Doubts</L> : <span className="dbt-back">{t.course}</span>}
      <article>
        <h1>{t.title}</h1>
        <div className="dbt-by"><Av n={t.author} s={28} /><b>{t.author}</b><span>{day(t.created_at)}</span>{t.section_only && <span>One section only</span>}
          {t.accepted_reply_id ? <span className="dbt-ok"><Ic k="solved" s={18} />Answered</span> : t.closed ? <span>Closed</span> : t.kind === "doubt" && <span className="dbt-wait">Waiting for an answer</span>}</div>
        <p className="dbt-body">{t.body}</p>
        <div className="dbt-acts">{helpful(null, t.upvotes, t.voted, t.mine)}
          {!t.mine && <button className="btn ghost sm" onClick={() => report(null)}><Ic k="flag" s={16} />Report</button>}
          {t.can_moderate && <>
            <button className="btn ghost sm" disabled={busy} onClick={() => mod(null, t.pinned ? "unpin" : "pin", t.pinned ? "Unpinned." : "Pinned to the top.")}><Ic k="pin" s={16} />{t.pinned ? "Unpin" : "Pin"}</button>
            <button className="btn ghost sm" disabled={busy} onClick={() => mod(null, t.closed ? "open" : "close", t.closed ? "Open again." : "Closed for replies.")}><Ic k="lock" s={16} />{t.closed ? "Open again" : "Close"}</button>
            {t.locked ? <button className="btn ghost sm" disabled={busy} onClick={() => mod(null, "unlock", "Replies are open.")}><Ic k="clock" s={16} />Show replies now</button>
              : <button className="btn ghost sm" onClick={() => layer.open(<Hold send={(until) => mod(null, "lock", "Replies are held until then.", { until })} />)}><Ic k="clock" s={16} />Hold replies</button>}
            {t.hidden ? <button className="btn ghost sm" disabled={busy} onClick={() => mod(null, "unhide", "Shown again.")}><Ic k="eye" s={16} />Show again</button>
              : <button className="btn ghost sm" onClick={() => hide(null)}><Ic k="eye" s={16} />Hide</button>}
          </>}
        </div>
        {reported(null)}
        {t.hidden && <MsgBox type="info" lead="Hidden by the teacher." detail={t.hidden_reason ?? undefined} />}
        {t.locked && t.locked_until && <MsgBox type="info" lead={`This is graded work. Replies show on ${istLong(t.locked_until)}.`} detail={t.replies_held ? `${many(t.replies_held, "reply is", "replies are")} held until then.` : undefined} />}
      </article>
      <h2>{t.replies.length ? many(t.replies.length, "reply", "replies") : "No replies yet"}</h2>
      {t.replies.map((r) => {
        const ta = r.student_id != null && tas.includes(r.student_id);
        return (
          <div key={r.id} className={`dbt-rep${r.accepted ? " is-ans" : ""}`} id={`r${r.id}`}>
            <div className="dbt-by"><Av n={r.author} s={28} /><b>{r.author}</b>{r.staff ? <span>Teacher</span> : ta && <span>Teaching assistant</span>}<span>{ago(r.created_at)}</span>{r.accepted && <span className="dbt-ok"><Ic k="solved" s={18} />This solved it</span>}</div>
            <p className="dbt-body">{r.body ?? "Hidden by the teacher."}</p>
            {r.hidden && r.body && <p className="dbt-note">Hidden from students{r.hidden_reason ? `: ${r.hidden_reason}` : ""}</p>}
            <div className="dbt-acts">
              {t.can_accept && !r.hidden && <button className="btn ghost sm" disabled={busy} onClick={() => act("accept_reply", { p_reply: r.id }, r.accepted ? "No longer the answer." : "Marked as the answer.")}><Ic k="solved" s={16} />{r.accepted ? "Not the answer" : "This solved it"}</button>}
              {helpful(r.id, r.upvotes, r.voted, r.mine)}
              {!r.mine && <button className="btn ghost sm" onClick={() => report(r.id)}><Ic k="flag" s={16} />Report</button>}
              {t.can_moderate && <button className="btn ghost sm" disabled={busy} onClick={() => (r.hidden ? mod(r.id, "unhide", "Shown again.") : hide(r.id))}><Ic k="eye" s={16} />{r.hidden ? "Show again" : "Hide"}</button>}
              {t.can_moderate && r.student_id != null && <button className="btn ghost sm" disabled={busy} title="A teaching assistant can mark answers and share study material in this course"
                onClick={() => act("set_course_ta", { p_semester: t.semester_id, p_course: t.course_id, p_student: r.student_id, p_on: !ta }, ta ? "No longer a teaching assistant." : "Now a teaching assistant for this course.")}><Ic k="user" s={16} />{ta ? "Remove as assistant" : "Make teaching assistant"}</button>}
            </div>
            {reported(r.id)}
          </div>
        );
      })}
      {t.can_reply ? (
        <form className="dbt-form dbt-write" onSubmit={(e) => { e.preventDefault(); void (async () => { if (await act("post_reply", { p_thread: t.id, p_body: reply, p_anonymous: false }, "Replied.")) setReply(""); })(); }}>
          <textarea ref={box} className="field" rows={4} required maxLength={8000} aria-label="Your reply" placeholder="Write a reply" value={reply} onChange={(e) => setReply(e.target.value)} />
          <button className="btn pri" type="submit" disabled={busy || !reply.trim()}>Reply</button>
        </form>
      ) : !t.hidden && <p className="dbt-note">{t.closed ? "This doubt is closed." : "Replies are closed until the work is due."}</p>}
    </div>
  );
}

function Reason({ title, label, send }: { title: string; label: string; send: (reason: string) => Promise<boolean> }) {
  const { close } = useLayer();
  const [v, setV] = useState("");
  return (
    <Modal title={title} foot={<><button className="btn ghost" onClick={close}>Cancel</button><button className="btn pri" type="submit" form="dbt-why" disabled={v.trim().length < 3}>{label}</button></>}>
      <form id="dbt-why" className="dbt-form" onSubmit={(e) => { e.preventDefault(); void (async () => { if (await send(v.trim())) close(); })(); }}>
        <label>{label === "Hide" ? "Reason, the writer sees it" : "What is wrong with it?"}<input className="field" autoFocus required minLength={3} maxLength={200} value={v} onChange={(e) => setV(e.target.value)} /></label>
      </form>
    </Modal>
  );
}
function Hold({ send }: { send: (until: string | null) => Promise<boolean> }) {
  const { close } = useLayer();
  const [v, setV] = useState("");
  return (
    <Modal title="Hold replies" foot={<><button className="btn ghost" onClick={close}>Cancel</button><button className="btn pri" type="submit" form="dbt-hold" disabled={!v}>Hold</button></>}>
      <form id="dbt-hold" className="dbt-form" onSubmit={(e) => { e.preventDefault(); void (async () => { if (await send(istInputToIso(v))) close(); })(); }}>
        <label>Students see the replies from<input className="field" type="datetime-local" autoFocus required value={v} onChange={(e) => setV(e.target.value)} /></label>
        <p className="dbt-note">Use this for graded work, so no one sees the answer before it&apos;s due.</p>
      </form>
    </Modal>
  );
}
