"use client";
// Course discussion as a student uses it: the threads of one course in a table, asking in the side panel, and one thread as a
// page with its replies. Teachers, who also moderate, keep board.tsx. The database decides what each person may see and do.
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Input as SearchInput, Btn, Filter, FilterBar, Note, PageHead } from "@/ui/parts";
import { Checkbox, Choices, Icon, Sign, StateButton } from "@/ui/kit";
import { FactBlocks, None, PanelButton, Records } from "@/components/student/record-list";
import { Thread } from "@/components/student/thread";
import { istLong, istShort } from "@/lib/ist";
import { acceptReply, flag, listThreads, myBoards, postReply, postThread, similar, viewThread, vote, type Board, type ThreadRow, type ThreadView } from "@/lib/board-live";

type Said = { ok: boolean; text: string } | null;
export const KIND: Record<string, string> = { doubt: "Doubt", discussion: "Discussion", resource: "Resource", announcement: "Announcement" };
const START = "What I am stuck on:\n\nWhat I tried:\n";
const PAGE = 30;
const boardKey = (b: { semester_id: number; course_id: number }) => `${b.semester_id}-${b.course_id}`;
const BASE = "/dashboard/discuss";
export const Wait = ({ children }: { children: string }) => <p role="status" className="text-[14px] text-ink-900">{children}</p>;
const say = (msg: Said) => msg && <Note ok={msg.ok}>{msg.text}</Note>;

export function StudentBoards({ start }: { start: string }) {
  const [boards, setBoards] = useState<Board[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [cur, setCur] = useState(start);
  useEffect(() => {
    let live = true;
    myBoards().then((r) => { if (!live) return; if (r.ok) setBoards(r.data ?? []); else { setErr(r.error); setBoards([]); } });
    return () => { live = false; };
  }, []);
  const board = boards?.find((b) => boardKey(b) === cur) ?? boards?.[0] ?? null;
  return (
    <div>
      <PageHead title="Course discussion">{board && <PanelButton key={boardKey(board)} label={`Ask in ${board.code}`} icon="plus"><Ask board={board} /></PanelButton>}</PageHead>
      {!boards ? <Wait>Loading your courses</Wait> : err ? <Note ok={false}>{err}</Note> : !board ? <None>No course boards yet. A board appears for each course you take.</None>
        : <Threads key={boardKey(board)} board={board} boards={boards} choose={setCur} />}
    </div>
  );
}

function Threads({ board, boards, choose }: { board: Board; boards: Board[]; choose: (key: string) => void }) {
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [week, setWeek] = useState("");
  const [rows, setRows] = useState<ThreadRow[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async (offset: number) => {
    setLoading(true); setErr(null);
    const r = await listThreads(board.semester_id, board.course_id, filter, week ? Number(week) : null, query, offset);
    setLoading(false);
    if (!r.ok) { setErr(r.error); return; }
    const got = r.data ?? [];
    setRows((old) => (offset ? [...old, ...got] : got));
    setMore(got.length === PAGE);
  }, [board.semester_id, board.course_id, filter, week, query]);
  useEffect(() => { let live = true; (async () => { if (live) await load(0); })(); return () => { live = false; }; }, [load]);
  const status = (t: ThreadRow) => (t.hidden ? "Hidden by the teacher" : t.accepted ? <span className="kc-word"><Sign kind="ok" size={18} />Answered</span> : t.closed ? "Closed" : t.answered ? "Teacher replied" : t.kind === "doubt" ? "Waiting for an answer" : "");
  const changed = filter !== "all" || !!week || !!query;
  return (
    <>
      <FilterBar clear={changed ? () => { setFilter("all"); setWeek(""); setQ(""); setQuery(""); } : null}>
        {boards.length > 1 && <Filter label="Course" value={boardKey(board)} onChange={choose} options={boards.map((b) => ({ value: boardKey(b), label: `${b.code} ${b.name}${b.unanswered ? `, ${b.unanswered} unanswered` : ""}` }))} />}
        <form onSubmit={(e) => { e.preventDefault(); setQuery(q.trim()); }}><SearchInput type="search" aria-label="Search this course" placeholder="Search this course" value={q} className="h-9 max-sm:w-full sm:w-64!" onChange={(e) => { setQ(e.target.value); if (!e.target.value) setQuery(""); }} /></form>
        <Filter label="Show" value={filter} changed={filter !== "all"} onChange={setFilter} options={[{ value: "all", label: "All" }, { value: "unanswered", label: "Unanswered" }, { value: "mine", label: "Mine" }, { value: "resources", label: "Resources and announcements" }]} />
        <Filter label="Week" value={week} changed={!!week} onChange={setWeek} options={[{ value: "", label: "Any" }, ...Array.from({ length: 16 }, (_, i) => ({ value: String(i + 1), label: `Week ${i + 1}` }))]} />
      </FilterBar>
      {err && <div className="mb-4"><Note ok={false}>{err}</Note></div>}
      {loading && rows.length === 0 ? <Wait>Loading</Wait> : (
        <Records art="no-results" label={`${board.code} ${board.name}`} size={100000} none={changed ? "Nothing matches." : "No threads yet."}
          columns={[{ label: "Thread" }, { label: "Kind", width: "13%", wide: true }, { label: "By", width: "15%", wide: true }, { label: "Replies", width: "8%", align: "right" }, { label: "Helpful", width: "8%", align: "right", wide: true }, { label: "Last change", width: "14%" }, { label: "Status", width: "17%" }]}
          rows={rows.map((t) => ({
            id: t.id, name: t.title, href: `${BASE}?thread=${t.id}`,
            cells: [<span key="t">{t.pinned && <span className="font-semibold">Pinned: </span>}{t.title}</span>, `${KIND[t.kind] ?? t.kind}${t.week ? `, week ${t.week}` : ""}`, `${t.author}${t.section_only ? ", my section" : ""}`, t.reply_count, t.upvotes, istShort(t.last_activity_at), <span key="s">{status(t)}</span>],
          }))} />
      )}
      {more && <div className="mt-4"><Btn size={28} disabled={loading} onClick={() => load(rows.length)}>{loading ? "Loading" : "Show more"}</Btn></div>}
    </>
  );
}

function Ask({ board }: { board: Board }) {
  const router = useRouter();
  const kinds = board.role === "ta" ? ["doubt", "discussion", "resource"] : ["doubt", "discussion"];
  const [kind, setKind] = useState("doubt");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState(START);
  const [week, setWeek] = useState("");
  const [tags, setTags] = useState("");
  const [mine, setMine] = useState(false);
  const [like, setLike] = useState<{ id: number; title: string; answered: boolean; reply_count: number }[]>([]);
  const [msg, setMsg] = useState<Said>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const typeTitle = (v: string) => {
    setTitle(v);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => { const r = await similar(board.semester_id, board.course_id, v); setLike(r.ok ? r.data ?? [] : []); }, 500);
  };
  const send = async () => {
    setBusy(true); setMsg(null);
    const r = await postThread({ sem: board.semester_id, course: board.course_id, title, body: body.trim() === START.trim() ? "" : body, kind, week: week ? Number(week) : null, tags: tags.split(/[,\s]+/).filter(Boolean).slice(0, 5), sectionOnly: mine });
    setBusy(false);
    if (r.ok) router.push(`${BASE}?thread=${Number(r.data)}`); else setMsg({ ok: false, text: r.error });
  };
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <Choices label="Kind of thread" options={kinds.map((k) => ({ value: k, label: KIND[k] }))} value={kind} onChange={(v) => setKind(v[0])} />
      <Field label="Title" htmlFor="th-title"><Input id="th-title" required minLength={3} maxLength={160} value={title} onChange={(e) => typeTitle(e.target.value)} placeholder="What it is about, in a few words" /></Field>
      {like.length > 0 && (
        <div className="space-y-2 text-[14px] text-ink-900">
          <p className="font-semibold">Asked before?</p>
          <ul className="space-y-2">{like.map((x) => <li key={x.id}><button type="button" className="w-full rounded-[8px] bg-panel px-4 py-2.5 text-left hover:bg-[#e9e9e9]" onClick={() => router.push(`${BASE}?thread=${x.id}`)}>{x.title}<span className="block text-[13px]">{x.reply_count} {x.reply_count === 1 ? "reply" : "replies"}{x.answered ? ", answered" : ""}</span></button></li>)}</ul>
        </div>
      )}
      <Field label="Your question" htmlFor="th-body" hint="One question in a thread. No answers to graded work before it is due."><Textarea id="th-body" rows={8} maxLength={8000} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
      <Checkbox label="Only my section" checked={mine} onChange={(e) => setMine(e.target.checked)} />
      <details>
        <summary className="cursor-pointer text-[14px] font-semibold text-ink-900">More</summary>
        <div className="mt-3 space-y-5">
          <Field label="Week" htmlFor="th-week"><Input id="th-week" inputMode="numeric" className="w-24" value={week} onChange={(e) => setWeek(e.target.value.replace(/\D/g, "").slice(0, 2))} /></Field>
          <Field label="Tags" htmlFor="th-tags"><Input id="th-tags" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="unit2, lab" /></Field>
        </div>
      </details>
      <StateButton type="submit" state={busy ? "working" : "ready"} ready="Post" working="Posting" done="Posted" disabled={title.trim().length < 3} />
      {say(msg)}
    </form>
  );
}

// ------------------------------------------------------------ one thread
export function StudentThread({ id }: { id: number }) {
  const [t, setT] = useState<ThreadView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<Said>(null);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<{ reply: number | null } | null>(null);
  const reload = useCallback(async () => { const r = await viewThread(id); if (r.ok) setT(r.data); else setErr(r.error); }, [id]);
  useEffect(() => { let live = true; (async () => { if (live) await reload(); })(); return () => { live = false; }; }, [reload]);
  const act = async (fn: () => Promise<{ ok: boolean; error?: string }>, done: string) => {
    setBusy(true); setMsg(null);
    const r = await fn();
    setBusy(false);
    setMsg(r.ok ? { ok: true, text: done } : { ok: false, text: r.error ?? "That did not work. Try again." });
    if (r.ok) await reload();
    return r.ok;
  };
  const back = { href: t ? `${BASE}?board=${boardKey(t)}` : BASE, label: "Course discussion" };
  if (err || !t) return <div><PageHead title="Course discussion" back={back} />{err ? <Note ok={false}>{err}</Note> : <Wait>Loading</Wait>}</div>;
  const report = async (reason: string) => { if (wrong && await act(() => flag(t.id, wrong.reply, reason), "Reported to the teachers.")) setWrong(null); };
  const bar = (r: { id: number | null; mine: boolean; upvotes: number; voted: boolean }, more?: React.ReactNode) => (
    <div className="mt-2 space-y-3">
      <div className="flex flex-wrap items-center gap-1">
        {r.mine ? <span className="text-[13px]">Helpful to {r.upvotes}</span> : <Btn size={28} className="bg-white!" aria-pressed={r.voted} disabled={busy} onClick={() => act(() => (r.id === null ? vote(t.id, null) : vote(null, r.id)), r.voted ? "Taken back." : "Marked as helpful.")}>{r.voted && <Icon name="check" size={14} />}Helpful, {r.upvotes}</Btn>}
        {more}
        {!r.mine && <Btn size={28} kind="quiet" disabled={busy} onClick={() => setWrong({ reply: r.id })}>Report</Btn>}
      </div>
      {wrong && wrong.reply === r.id && <Report busy={busy} send={report} cancel={() => setWrong(null)} />}
    </div>
  );
  return (
    <div>
      <PageHead title={t.title} back={back} />
      <FactBlocks facts={[["Course", t.course], ["Kind", `${KIND[t.kind] ?? t.kind}${t.week ? `, week ${t.week}` : ""}`], ["Seen by", t.section_only && "One section"], ["Tags", t.tags.join(", ")], ["Status", t.closed ? "Closed" : t.accepted_reply_id ? "Answered" : t.kind === "doubt" ? "Waiting for an answer" : ""]]} />
      <div className="space-y-5">
        {t.hidden && <p className="kc-warn"><Icon name="warning-circle" size={18} />Hidden by the teacher{t.hidden_reason ? `: ${t.hidden_reason}` : ""}.</p>}
        {t.locked && t.locked_until && <p className="text-[14px] text-ink-900">A graded question: replies open on {istLong(t.locked_until)}.{t.replies_held ? ` ${t.replies_held} ${t.replies_held === 1 ? "reply is" : "replies are"} held until then.` : ""}</p>}
        <Thread posts={[
          { id: "q", name: t.author, staffId: t.author_staff, studentId: t.author_student, at: istShort(t.created_at), body: t.body, after: bar({ id: null, mine: t.mine, upvotes: t.upvotes, voted: t.voted }) },
          ...t.replies.map((r) => ({
            id: r.id, name: r.author, staffId: r.author_staff, studentId: r.author_student, at: istShort(r.created_at), reply: true, body: r.body ?? (r.hidden ? "Hidden by the teacher." : ""),
            mark: r.accepted ? <span className="kc-word"><Sign kind="ok" size={18} />Accepted answer</span> : r.staff ? <span className="text-[13px]">Teacher</span> : undefined,
            after: <>{r.hidden && r.body && <p className="mt-1 text-[13px]">Hidden{r.hidden_reason ? `: ${r.hidden_reason}` : ""}</p>}{bar({ id: r.id, mine: r.mine, upvotes: r.upvotes, voted: r.voted }, t.can_accept && !r.hidden && <Btn size={28} className="bg-white!" disabled={busy} onClick={() => act(() => acceptReply(r.id), r.accepted ? "No longer the answer." : "Marked as the answer.")}>{r.accepted ? "Not the answer" : "Mark as the answer"}</Btn>)}</>,
          })),
        ]} />
        {say(msg)}
        {t.can_reply ? (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void (async () => { if (await act(() => postReply(t.id, reply), "Replied.")) setReply(""); })(); }}>
            <Field label="Your reply" htmlFor="th-reply"><Textarea id="th-reply" rows={3} required maxLength={8000} value={reply} onChange={(e) => setReply(e.target.value)} /></Field>
            <StateButton type="submit" state={busy ? "working" : "ready"} ready="Reply" working="Sending" done="Sent" disabled={!reply.trim()} />
          </form>
        ) : t.closed && <None>This thread is closed.</None>}
      </div>
    </div>
  );
}

export function Report({ busy, send, cancel }: { busy: boolean; send: (reason: string) => void; cancel: () => void }) {
  const [why, setWhy] = useState("");
  return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); send(why.trim()); }}>
      <Input autoFocus required maxLength={300} aria-label="What is wrong with it" placeholder="What is wrong with it?" className="min-w-0 flex-1 bg-white" value={why} onChange={(e) => setWhy(e.target.value)} />
      <Btn type="submit" size={28} className="bg-white!" disabled={busy || !why.trim()}>Send report</Btn>
      <Btn size={28} kind="quiet" onClick={cancel}>Cancel</Btn>
    </form>
  );
}
