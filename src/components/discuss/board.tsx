"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/empty";
import {
  myBoards, boardQueue, listThreads, similar, viewThread, postThread, postReply, acceptReply, vote, moderate, flag, setTa, courseTas,
  type Board, type ThreadRow, type ThreadView, type QueueRow,
} from "@/lib/board-live";

type Msg = { ok: boolean; text: string } | null;
function Note({ m }: { m: Msg }) {
  if (!m) return null;
  return <span role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</span>;
}
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const KIND: Record<string, string> = { doubt: "Doubt", discussion: "Discussion", resource: "Resource", announcement: "Announcement" };
const RULES = "What I am stuck on:\n\nWhat I tried:\n\n(Search first; one question per thread; no answers to graded work before it is due.)";
const chip = (on: boolean) => `rounded-sm border px-2.5 py-1 text-[13px] ${on ? "border-ink-900 bg-ink-900 text-white" : "border-hair bg-white text-ink-700 hover:bg-panel"}`;

// Course discussion and doubts: one private board per course this semester for its students and teachers.
export function CourseBoard({ startThread }: { startThread: number | null }) {
  const [boards, setBoards] = useState<Board[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [cur, setCur] = useState<string>("");
  const [queue, setQueue] = useState(false);
  const [thread, setThread] = useState<number | null>(startThread);
  useEffect(() => {
    let live = true;
    myBoards().then((r) => { if (!live) return; if (r.ok) { setBoards(r.data ?? []); } else { setErr(r.error); setBoards([]); } });
    return () => { live = false; };
  }, []);
  const board = boards?.find((b) => `${b.semester_id}-${b.course_id}` === cur) ?? boards?.[0] ?? null;
  const staff = !!boards?.some((b) => ["teacher", "lead", "admin"].includes(b.role));
  if (!boards) return <p className="text-[13px] text-ink-500">Loading your courses...</p>;
  if (err) return <p role="alert" className="text-[13px] text-down">{err}</p>;
  if (!boards.length && !thread) return <EmptyState art="nothing-yet" title="No course boards" hint="Each course you are registered for, or teach, this semester has a discussion board here." />;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5" role="navigation" aria-label="Choose a course">
        {staff && <button type="button" className={chip(queue)} onClick={() => { setQueue(true); setThread(null); }}>To answer</button>}
        {boards.map((b) => {
          const k = `${b.semester_id}-${b.course_id}`;
          return <button key={k} type="button" className={chip(!queue && board != null && `${board.semester_id}-${board.course_id}` === k)} onClick={() => { setCur(k); setQueue(false); setThread(null); }}>
            {b.code}{b.unanswered ? ` (${b.unanswered})` : ""}{b.flagged ? " !" : ""}</button>;
        })}
      </div>
      {thread ? <ThreadPage key={thread} id={thread} onBack={() => setThread(null)} />
        : queue ? <Queue onOpen={setThread} />
        : board ? <ThreadList key={`${board.semester_id}-${board.course_id}`} board={board} onOpen={setThread} /> : null}
    </div>
  );
}

function Queue({ onOpen }: { onOpen: (id: number) => void }) {
  const [rows, setRows] = useState<QueueRow[] | null>(null);
  useEffect(() => { let live = true; boardQueue().then((r) => { if (live) setRows(r.ok ? r.data ?? [] : []); }); return () => { live = false; }; }, []);
  if (!rows) return <p className="text-[13px] text-ink-500">Loading...</p>;
  if (!rows.length) return <EmptyState art="nothing-yet" title="Nothing waiting" hint="Doubts nobody from the teaching team has answered, and reported posts, appear here." />;
  return (
    <Card><CardHeader title={`To answer (${rows.length})`} /><CardBody className="p-0">
      <ul>{rows.map((r) => (
        <li key={r.thread_id} className="flex flex-wrap items-center gap-2 border-t border-hair px-4 py-2 text-[13px] first:border-t-0">
          <span className={`w-20 font-medium ${r.why === "reported" ? "text-down" : "text-ink-700"}`}>{r.why === "reported" ? "Reported" : "Unanswered"}</span>
          <span className="w-20 text-ink-500">{r.course_code}</span>
          <button type="button" className="flex-1 text-left text-[#0F6CBD] hover:underline" onClick={() => onOpen(r.thread_id)}>{r.title}</button>
          <span className="text-[12px] text-ink-500">{when(r.created_at)}</span>
        </li>))}</ul>
    </CardBody></Card>
  );
}

function ThreadList({ board, onOpen }: { board: Board; onOpen: (id: number) => void }) {
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [week, setWeek] = useState<number | null>(null);
  const [rows, setRows] = useState<ThreadRow[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<Msg>(null);
  const [composing, setComposing] = useState(false);
  const mod = ["teacher", "lead", "admin"].includes(board.role);
  const load = useCallback(async (offset: number) => {
    setLoading(true);
    const r = await listThreads(board.semester_id, board.course_id, filter, week, query, offset);
    setLoading(false);
    if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
    const got = r.data ?? [];
    setRows((old) => (offset ? [...old, ...got] : got));
    setMore(got.length === 30);
  }, [board.semester_id, board.course_id, filter, week, query]);
  useEffect(() => { let live = true; (async () => { if (live) await load(0); })(); return () => { live = false; }; }, [load]);
  const filters: [string, string][] = [["all", "All"], ["unanswered", "Unanswered"], ["mine", "Mine"], ["resources", "Resources and announcements"], ...(mod ? [["flagged", "Reported"]] as [string, string][] : [])];
  return (
    <div className="space-y-3">
      <Card>
        <CardHeader title={`${board.code} ${board.name}`} action={<div className="flex items-center gap-2"><Note m={msg} />
          <Button size="sm" onClick={() => setComposing((x) => !x)}>{composing ? "Close" : mod && board.role !== "teacher" ? "New announcement" : "New thread"}</Button></div>} />
        <CardBody className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {filters.map(([k, l]) => <button key={k} type="button" className={chip(filter === k)} onClick={() => setFilter(k)}>{l}</button>)}
            <Select className="h-8 text-[12px]" aria-label="Week" value={week ?? ""} onChange={(e) => setWeek(e.target.value ? Number(e.target.value) : null)}>
              <option value="">Any week</option>{Array.from({ length: 16 }, (_, i) => <option key={i + 1} value={i + 1}>Week {i + 1}</option>)}</Select>
            <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); setQuery(q.trim()); }}>
              <Input className="h-8 w-52 text-[12px]" aria-label="Search the board" placeholder="Search this course" value={q} onChange={(e) => setQ(e.target.value)} />
              <Button size="sm" variant="subtle" type="submit">Search</Button>
            </form>
          </div>
          {composing && <Composer board={board} onDone={(id) => { setComposing(false); onOpen(id); }} />}
        </CardBody>
      </Card>
      {rows.length === 0 && !loading ? <EmptyState art="nothing-yet" title={query ? "Nothing matches" : "No threads yet"} hint="Ask a doubt about the course; classmates, TAs and teachers answer." /> : (
        <Card><CardBody className="p-0">
          <ul>{rows.map((t) => (
            <li key={t.id} className="border-t border-hair px-4 py-2.5 first:border-t-0">
              <button type="button" className="block w-full text-left" onClick={() => onOpen(t.id)}>
                <span className="flex flex-wrap items-center gap-2 text-[13px]">
                  {t.pinned && <span className="text-[12px] font-medium text-ink-900">Pinned</span>}
                  <span className="text-[12px] text-ink-500">{KIND[t.kind] ?? t.kind}{t.week ? `, week ${t.week}` : ""}</span>
                  <b className="text-[#0F6CBD]">{t.title}</b>
                  {t.accepted ? <span className="text-[12px] font-medium text-up">Answered</span> : t.answered ? <span className="text-[12px] text-up">Teacher replied</span> : t.kind === "doubt" ? <span className="text-[12px] text-ink-500">Waiting for an answer</span> : null}
                  {t.closed && <span className="text-[12px] text-ink-500">Closed</span>}
                  {t.hidden && <span className="text-[12px] text-down">Hidden</span>}
                  {t.flags > 0 && <span className="text-[12px] font-medium text-down">Reported ({t.flags})</span>}
                </span>
                <span className="mt-0.5 block text-[12px] text-ink-500">{t.snippet}</span>
                <span className="mt-0.5 block text-[12px] text-ink-500">{t.author}{t.section_only ? " · my section only" : ""} · {t.reply_count} repl{t.reply_count === 1 ? "y" : "ies"} · {t.upvotes} upvote{t.upvotes === 1 ? "" : "s"} · {when(t.last_activity_at)}
                  {t.tags.length ? ` · ${t.tags.map((x) => `#${x}`).join(" ")}` : ""}</span>
              </button>
            </li>))}</ul>
          {more && <div className="border-t border-hair px-4 py-2"><Button size="sm" variant="subtle" disabled={loading} onClick={() => load(rows.length)}>Show more</Button></div>}
        </CardBody></Card>
      )}
    </div>
  );
}

function Composer({ board, onDone }: { board: Board; onDone: (id: number) => void }) {
  const student = board.role === "student" || board.role === "ta";
  const kinds = board.role === "student" ? ["doubt", "discussion"] : board.role === "ta" ? ["doubt", "discussion", "resource"] : board.role === "teacher" ? ["announcement", "resource", "discussion"] : ["announcement"];
  const [kind, setKind] = useState(kinds[0]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState(student ? RULES : "");
  const [week, setWeek] = useState("");
  const [tags, setTags] = useState("");
  const [anon, setAnon] = useState(false);
  const [mine, setMine] = useState(false);
  const [like, setLike] = useState<{ id: number; title: string; answered: boolean; reply_count: number }[]>([]);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typeTitle = (v: string) => {
    setTitle(v);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => { const r = await similar(board.semester_id, board.course_id, v); setLike(r.ok ? r.data ?? [] : []); }, 500);
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const send = async () => {
    setBusy(true); setMsg(null);
    const r = await postThread({ sem: board.semester_id, course: board.course_id, title, body: body.trim() === RULES.trim() ? "" : body, kind, week: week ? Number(week) : null,
      tags: tags.split(/[,\s]+/).filter(Boolean).slice(0, 5), anonymous: anon, sectionOnly: mine });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
    onDone(Number(r.data));
  };
  return (
    <div className="space-y-2 rounded-sm border border-hair p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select className="h-9 text-[13px]" aria-label="Kind of thread" value={kind} onChange={(e) => setKind(e.target.value)}>{kinds.map((k) => <option key={k} value={k}>{KIND[k]}</option>)}</Select>
        <Input className="h-9 min-w-64 flex-1 text-[13px]" aria-label="Thread title" placeholder="A title that says what it is about" value={title} maxLength={160} onChange={(e) => typeTitle(e.target.value)} />
      </div>
      {like.length > 0 && (
        <div className="text-[12px] text-ink-700"><p className="font-medium">Asked before?</p>
          <ul>{like.map((x) => <li key={x.id}><button type="button" className="text-[#0F6CBD] hover:underline" onClick={() => onDone(x.id)}>{x.title}</button>{x.answered ? " (answered)" : ""}, {x.reply_count} replies</li>)}</ul></div>
      )}
      <Textarea className="min-h-32 text-[13px]" aria-label="Thread text" value={body} maxLength={8000} onChange={(e) => setBody(e.target.value)} />
      <div className="flex flex-wrap items-center gap-3 text-[12px] text-ink-700">
        <label className="flex items-center gap-1">Week<Input className="h-8 w-16 text-[12px]" aria-label="Week number" value={week} onChange={(e) => setWeek(e.target.value.replace(/\D/g, "").slice(0, 2))} /></label>
        <label className="flex items-center gap-1">Tags<Input className="h-8 w-48 text-[12px]" aria-label="Tags" placeholder="for example unit2, lab" value={tags} onChange={(e) => setTags(e.target.value)} /></label>
        {student && <label className="flex items-center gap-1"><input type="checkbox" checked={anon} onChange={(e) => setAnon(e.target.checked)} />Anonymous to classmates (teachers still see your name)</label>}
        {student && <label className="flex items-center gap-1"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />Only my section</label>}
      </div>
      <div className="flex items-center gap-2"><Button size="sm" disabled={busy || title.trim().length < 3} onClick={send}>Post</Button><Note m={msg} /></div>
    </div>
  );
}

function ThreadPage({ id, onBack }: { id: number; onBack: () => void }) {
  const [t, setT] = useState<ThreadView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [reply, setReply] = useState("");
  const [anon, setAnon] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [until, setUntil] = useState("");
  const [tas, setTas] = useState<{ student_id: number; name: string }[]>([]);
  const reload = useCallback(async () => {
    const r = await viewThread(id);
    if (!r.ok) { setErr(r.error); return; }
    setT(r.data);
    if (r.data.can_moderate) { const x = await courseTas(r.data.semester_id, r.data.course_id); setTas(x.ok ? x.data ?? [] : []); }
  }, [id]);
  useEffect(() => { let live = true; (async () => { if (live) await reload(); })(); return () => { live = false; }; }, [reload]);
  const act = async (fn: () => Promise<{ ok: boolean; error?: string }>, done: string) => {
    setBusy(true); setMsg(null);
    const r = await fn();
    setBusy(false);
    setMsg(r.ok ? { ok: true, text: done } : { ok: false, text: r.error ?? "Failed." });
    if (r.ok) await reload();
    return r.ok;
  };
  if (err) return <div className="space-y-2"><Button size="sm" variant="ghost" onClick={onBack}>Back</Button><p role="alert" className="text-[13px] text-down">{err}</p></div>;
  if (!t) return <p className="text-[13px] text-ink-500">Loading...</p>;
  const isStudentTeam = t.role === "student" || t.role === "ta";
  const taIds = new Set(tas.map((x) => x.student_id));
  const askReason = () => { if (reason.trim().length < 3) { setMsg({ ok: false, text: "Write the reason in the box first (the writer sees it)." }); return null; } return reason.trim(); };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2"><Button size="sm" variant="ghost" onClick={onBack}>Back to the list</Button><Note m={msg} /></div>
      <Card>
        <CardHeader title={t.title} />
        <CardBody className="space-y-2 text-[13px]">
          <p className="text-[12px] text-ink-500">{t.course} · {KIND[t.kind] ?? t.kind}{t.week ? `, week ${t.week}` : ""} · {t.author}{t.section_only ? " · section only" : ""} · {when(t.created_at)}
            {t.tags.length ? ` · ${t.tags.map((x) => `#${x}`).join(" ")}` : ""}</p>
          {t.hidden && <p className="text-down">Hidden by the teacher{t.hidden_reason ? `: ${t.hidden_reason}` : ""}.</p>}
          {t.closed && <p className="text-ink-500">This thread is closed.</p>}
          {t.locked && <p className="text-ink-700">A graded question: replies open on {new Date(t.locked_until!).toLocaleString("en-IN")}.{t.replies_held ? ` ${t.replies_held} repl${t.replies_held === 1 ? "y is" : "ies are"} held until then.` : ""}</p>}
          <p className="whitespace-pre-wrap break-words text-ink-900">{t.body}</p>
          <div className="flex flex-wrap items-center gap-2">
            {!t.mine && <Button size="sm" variant="subtle" disabled={busy} onClick={() => act(() => vote(t.id, null), t.voted ? "Upvote taken back." : "Upvoted.")}>{t.voted ? "Upvoted" : "Upvote"} ({t.upvotes})</Button>}
            {t.mine && <span className="text-[12px] text-ink-500">{t.upvotes} upvote{t.upvotes === 1 ? "" : "s"}</span>}
            {!t.mine && <Button size="sm" variant="ghost" disabled={busy} onClick={() => { const r = window.prompt("What is wrong with this post?"); if (r) void act(() => flag(t.id, null, r), "Reported to the teachers."); }}>Report</Button>}
          </div>
          {t.can_moderate && (
            <div className="space-y-1.5 rounded-sm border border-hair p-2 text-[12px]">
              <p className="font-medium text-ink-700">Moderate{t.flags.length ? `: ${t.flags.length} report${t.flags.length > 1 ? "s" : ""}: ${t.flags.map((f) => f.reason).join("; ")}` : ""}</p>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button size="sm" variant="subtle" disabled={busy} onClick={() => act(() => moderate(t.id, null, t.pinned ? "unpin" : "pin"), t.pinned ? "Unpinned." : "Pinned.")}>{t.pinned ? "Unpin" : "Pin"}</Button>
                <Button size="sm" variant="subtle" disabled={busy} onClick={() => act(() => moderate(t.id, null, t.closed ? "open" : "close"), t.closed ? "Opened." : "Closed.")}>{t.closed ? "Open again" : "Close"}</Button>
                {t.hidden ? <Button size="sm" variant="subtle" disabled={busy} onClick={() => act(() => moderate(t.id, null, "unhide"), "Shown again.")}>Show again</Button>
                  : <Button size="sm" variant="subtle" disabled={busy} onClick={() => { const r = askReason(); if (r) void act(() => moderate(t.id, null, "hide", r), "Hidden."); }}>Hide</Button>}
                {t.flags.some((f) => f.reply_id == null) && <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(() => moderate(t.id, null, "dismiss"), "Report dismissed.")}>Dismiss report</Button>}
                <Input className="h-8 w-56 text-[12px]" aria-label="Reason for hiding" placeholder="Reason (for hiding)" value={reason} onChange={(e) => setReason(e.target.value)} />
                {t.locked ? <Button size="sm" variant="subtle" disabled={busy} onClick={() => act(() => moderate(t.id, null, "unlock"), "Replies open.")}>Open replies now</Button> : (<>
                  <Input type="datetime-local" className="h-8 text-[12px]" aria-label="Hold replies until" value={until} onChange={(e) => setUntil(e.target.value)} />
                  <Button size="sm" variant="subtle" disabled={busy || !until} onClick={() => act(() => moderate(t.id, null, "lock", undefined, new Date(until).toISOString()), "Replies held until then.")}>Hold replies (graded)</Button></>)}
              </div>
              {tas.length > 0 && <p className="text-ink-500">TAs: {tas.map((x) => x.name).join(", ")}</p>}
            </div>
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={`${t.replies.length} repl${t.replies.length === 1 ? "y" : "ies"}`} />
        <CardBody className="space-y-0 p-0">
          {t.replies.map((r) => (
            <div key={r.id} className={`border-t border-hair px-4 py-2.5 text-[13px] first:border-t-0 ${r.accepted ? "bg-[#F1FAF1]" : ""}`}>
              <p className="text-[12px] text-ink-500">{r.accepted && <b className="mr-1 text-up">Accepted answer</b>}{r.author} · {when(r.created_at)}{r.hidden ? ` · hidden${r.hidden_reason ? `: ${r.hidden_reason}` : ""}` : ""}</p>
              <p className="mt-0.5 whitespace-pre-wrap break-words text-ink-900">{r.body}</p>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                {!r.mine && <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(() => vote(null, r.id), r.voted ? "Upvote taken back." : "Upvoted.")}>{r.voted ? "Upvoted" : "Upvote"} ({r.upvotes})</Button>}
                {t.can_accept && !r.hidden && <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(() => acceptReply(r.id), r.accepted ? "No longer the answer." : "Marked as the answer.")}>{r.accepted ? "Not the answer" : "Mark as the answer"}</Button>}
                {!r.mine && <Button size="sm" variant="ghost" disabled={busy} onClick={() => { const x = window.prompt("What is wrong with this reply?"); if (x) void act(() => flag(t.id, r.id, x), "Reported to the teachers."); }}>Report</Button>}
                {t.can_moderate && (r.hidden
                  ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(() => moderate(null, r.id, "unhide"), "Shown again.")}>Show again</Button>
                  : <Button size="sm" variant="ghost" disabled={busy} onClick={() => { const x = askReason(); if (x) void act(() => moderate(null, r.id, "hide", x), "Hidden."); }}>Hide</Button>)}
                {t.can_moderate && t.flags.some((f) => f.reply_id === r.id) && <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(() => moderate(null, r.id, "dismiss"), "Report dismissed.")}>Dismiss report</Button>}
                {t.can_moderate && r.student_id && <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(() => setTa(t.semester_id, t.course_id, r.student_id!, !taIds.has(r.student_id!)), taIds.has(r.student_id!) ? "No longer a TA." : "Made a TA for this course.")}>{taIds.has(r.student_id) ? "Remove as TA" : "Make TA"}</Button>}
              </div>
            </div>
          ))}
          {t.can_reply ? (
            <div className="space-y-2 border-t border-hair px-4 py-3">
              <Textarea className="min-h-24 text-[13px]" aria-label="Your reply" placeholder="Write a reply" value={reply} maxLength={8000} onChange={(e) => setReply(e.target.value)} />
              <div className="flex flex-wrap items-center gap-3 text-[12px]">
                <Button size="sm" disabled={busy || !reply.trim()} onClick={async () => { if (await act(() => postReply(t.id, reply, anon), "Replied.")) setReply(""); }}>Reply</Button>
                {isStudentTeam && <label className="flex items-center gap-1"><input type="checkbox" checked={anon} onChange={(e) => setAnon(e.target.checked)} />Anonymous to classmates</label>}
              </div>
            </div>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}
