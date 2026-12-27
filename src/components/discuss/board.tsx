"use client";
// Course discussion for those who teach: the doubts still waiting come first, then the threads of any course, and one thread as a
// page with its replies. Pinning, closing, hiding and holding replies stand in one side panel. The database decides what each person may do.
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Btn, Filter, FilterBar, Fld, Input, Note, PageHead, Select, Textarea } from "@/ui/parts";
import { Checkbox, Choices, Icon, Sign, StateButton } from "@/ui/kit";
import { AskButton } from "@/components/student/ask-button";
import { FactBlocks, None, PanelButton, Records } from "@/components/student/record-list";
import { Thread } from "@/components/student/thread";
import { KIND, Report, Wait } from "@/components/discuss/student-board";
import { istInputToIso, istLong, istShort } from "@/lib/ist";
import {
  acceptReply, boardQueue, courseTas, flag, listThreads, moderate, myBoards, postReply, postThread, setTa, similar, viewThread, vote,
  type Board, type QueueRow, type ThreadRow, type ThreadView,
} from "@/lib/board-live";

type Said = { ok: boolean; text: string } | null;
type Act = (fn: () => Promise<{ ok: boolean; error?: string }>, done: string) => Promise<boolean>;
const BASE = "/dashboard/discuss";
const PAGE = 30;
const keyOf = (b: { semester_id: number; course_id: number }) => `${b.semester_id}-${b.course_id}`;
const moderates = (b: Board) => ["teacher", "lead", "admin"].includes(b.role);
const say = (m: Said) => m && <Note ok={m.ok}>{m.text}</Note>;
const replies = (n: number) => `${n} ${n === 1 ? "reply" : "replies"}`;

export function StaffBoards({ start }: { start: string }) {
  const [boards, setBoards] = useState<Board[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [cur, setCur] = useState(start); // empty: what waits for an answer, over every course
  useEffect(() => {
    let live = true;
    myBoards().then((r) => { if (!live) return; if (r.ok) setBoards(r.data ?? []); else { setErr(r.error); setBoards([]); } });
    return () => { live = false; };
  }, []);
  const staff = !!boards?.some(moderates);
  const board = boards?.find((b) => keyOf(b) === cur) ?? (staff ? null : boards?.[0] ?? null);
  return (
    <div>
      <PageHead title="Course discussion">{!!boards?.length && <PanelButton key={board ? keyOf(board) : "any"} label="New thread" icon="new"><Compose boards={boards} first={board ?? boards[0]} /></PanelButton>}</PageHead>
      {!boards ? <Wait>Loading your courses</Wait> : err ? <Note ok={false}>{err}</Note> : !boards.length ? <None>No course boards yet. A board appears for each course you teach.</None>
        : board ? <Threads key={keyOf(board)} board={board} boards={boards} choose={setCur} staff={staff} /> : <Waiting boards={boards} choose={setCur} />}
    </div>
  );
}

function CoursePick({ boards, value, choose, staff }: { boards: Board[]; value: string; choose: (key: string) => void; staff: boolean }) {
  return <Filter label="Threads" value={value} onChange={choose} options={[...(staff ? [{ value: "", label: "Waiting for an answer" }] : []),
    ...boards.map((b) => ({ value: keyOf(b), label: `${b.code} ${b.name}${b.unanswered ? `, ${b.unanswered} unanswered` : ""}${b.flagged ? ", reported" : ""}` }))]} />;
}

function Waiting({ boards, choose }: { boards: Board[]; choose: (key: string) => void }) {
  const [rows, setRows] = useState<QueueRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { let live = true; boardQueue().then((r) => { if (!live) return; if (!r.ok) setErr(r.error); setRows(r.ok ? r.data ?? [] : []); }); return () => { live = false; }; }, []);
  return (
    <>
      <FilterBar><CoursePick boards={boards} value="" choose={choose} staff /></FilterBar>
      {err ? <Note ok={false}>{err}</Note> : !rows ? <Wait>Loading</Wait> : (
        <Records art="all-done" label="Waiting for an answer" none="Nothing is waiting for you."
          columns={[{ label: "Thread" }, { label: "Course", width: "18%" }, { label: "Why", width: "18%" }, { label: "Asked", width: "16%" }]}
          rows={rows.map((r, i) => ({ id: `${r.thread_id}-${r.why}-${i}`, name: r.title, href: `${BASE}?thread=${r.thread_id}`,
            cells: [r.title, r.course_code, r.why === "reported" ? <span key="w" className="kc-word"><Icon name="warning-circle" size={16} />Reported</span> : "Unanswered", istShort(r.created_at)] }))} />
      )}
    </>
  );
}

function Threads({ board, boards, choose, staff }: { board: Board; boards: Board[]; choose: (key: string) => void; staff: boolean }) {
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
  const status = (t: ThreadRow) => (t.flags > 0 ? <span className="kc-word"><Icon name="warning-circle" size={16} />Reported{t.flags > 1 ? ` ${t.flags} times` : ""}</span> : t.hidden ? "Hidden" : t.accepted ? <span className="kc-word"><Sign kind="ok" size={18} />Answered</span>
    : t.closed ? "Closed" : t.answered ? "Teacher replied" : t.kind === "doubt" ? "Waiting for an answer" : "");
  const changed = filter !== "all" || !!week || !!query;
  return (
    <>
      <FilterBar clear={changed ? () => { setFilter("all"); setWeek(""); setQ(""); setQuery(""); } : null}>
        <CoursePick boards={boards} value={keyOf(board)} choose={choose} staff={staff} />
        <Filter label="Show" value={filter} changed={filter !== "all"} onChange={setFilter} options={[{ value: "all", label: "All" }, { value: "unanswered", label: "Unanswered" }, { value: "mine", label: "Mine" }, { value: "resources", label: "Resources and announcements" }, ...(moderates(board) ? [{ value: "flagged", label: "Reported" }] : [])]} />
        <Filter label="Week" value={week} changed={!!week} onChange={setWeek} options={[{ value: "", label: "Any" }, ...Array.from({ length: 16 }, (_, i) => ({ value: String(i + 1), label: `Week ${i + 1}` }))]} />
        <form onSubmit={(e) => { e.preventDefault(); setQuery(q.trim()); }}><Input type="search" aria-label="Search this course" placeholder="Search this course" value={q} className="h-9 max-sm:w-full sm:w-64!" onChange={(e) => { setQ(e.target.value); if (!e.target.value) setQuery(""); }} /></form>
      </FilterBar>
      {err && <div className="mb-4"><Note ok={false}>{err}</Note></div>}
      {loading && !rows.length ? <Wait>Loading</Wait> : (
        <Records art="no-results" label={`${board.code} ${board.name}`} size={100000} none={changed ? "Nothing matches." : "No threads yet."}
          columns={[{ label: "Thread" }, { label: "Kind", width: "13%", wide: true }, { label: "By", width: "15%", wide: true }, { label: "Replies", width: "8%", align: "right" }, { label: "Helpful", width: "8%", align: "right", wide: true }, { label: "Last change", width: "14%" }, { label: "Status", width: "17%" }]}
          rows={rows.map((t) => ({ id: t.id, name: t.title, href: `${BASE}?thread=${t.id}`,
            cells: [<span key="t">{t.pinned && <span className="font-semibold">Pinned: </span>}{t.title}</span>, `${KIND[t.kind] ?? t.kind}${t.week ? `, week ${t.week}` : ""}`, `${t.author}${t.section_only ? ", one section" : ""}`, t.reply_count, t.upvotes, istShort(t.last_activity_at), <span key="s">{status(t)}</span>] }))} />
      )}
      {more && <div className="mt-4"><Btn size={28} disabled={loading} onClick={() => load(rows.length)}>{loading ? "Loading" : "Show more"}</Btn></div>}
    </>
  );
}

function Compose({ boards, first }: { boards: Board[]; first: Board }) {
  const router = useRouter();
  const [cur, setCur] = useState(keyOf(first));
  const board = boards.find((b) => keyOf(b) === cur) ?? first;
  const student = board.role === "student" || board.role === "ta";
  const kinds = board.role === "student" ? ["doubt", "discussion"] : board.role === "ta" ? ["doubt", "discussion", "resource"] : board.role === "teacher" ? ["announcement", "resource", "discussion"] : ["announcement"];
  const [picked, setKind] = useState(kinds[0]);
  const kind = kinds.includes(picked) ? picked : kinds[0];
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [week, setWeek] = useState("");
  const [tags, setTags] = useState("");
  const [mine, setMine] = useState(false);
  const [like, setLike] = useState<{ id: number; title: string; answered: boolean; reply_count: number }[]>([]);
  const [msg, setMsg] = useState<Said>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    const t = setTimeout(async () => { const r = title.trim() ? await similar(board.semester_id, board.course_id, title) : null; if (live) setLike(r?.ok ? r.data ?? [] : []); }, 500);
    return () => { live = false; clearTimeout(t); };
  }, [title, board.semester_id, board.course_id]);
  const send = async () => {
    setBusy(true); setMsg(null);
    const r = await postThread({ sem: board.semester_id, course: board.course_id, title, body, kind, week: week ? Number(week) : null, tags: tags.split(/[,\s]+/).filter(Boolean).slice(0, 5), sectionOnly: student && mine });
    setBusy(false);
    if (r.ok) router.push(`${BASE}?thread=${Number(r.data)}`); else setMsg({ ok: false, text: r.error });
  };
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      {boards.length > 1 && <Fld label="Course" htmlFor="nt-course"><Select id="nt-course" required value={cur} onChange={(e) => setCur(e.target.value)}>{boards.map((b) => <option key={keyOf(b)} value={keyOf(b)}>{b.code} {b.name}</option>)}</Select></Fld>}
      {kinds.length > 1 && <Fld label="Kind"><Choices label="Kind" options={kinds.map((k) => ({ value: k, label: KIND[k] }))} value={kind} onChange={([v]) => setKind(v)} /></Fld>}
      <Fld label="Title" htmlFor="nt-title"><Input id="nt-title" required minLength={3} maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} /></Fld>
      {like.length > 0 && (
        <div className="space-y-2"><p className="font-semibold">Already on the board</p>
          <ul className="space-y-2">{like.map((x) => <li key={x.id}><button type="button" className="w-full rounded-[8px] bg-panel px-4 py-2.5 text-left hover:bg-[#e9e9e9]" onClick={() => router.push(`${BASE}?thread=${x.id}`)}>{x.title}<span className="block text-[13px]">{replies(x.reply_count)}{x.answered ? ", answered" : ""}</span></button></li>)}</ul></div>
      )}
      <Fld label="Message" htmlFor="nt-body"><Textarea id="nt-body" rows={7} maxLength={8000} value={body} onChange={(e) => setBody(e.target.value)} /></Fld>
      {student && <Checkbox label="Only my section" checked={mine} onChange={(e) => setMine(e.target.checked)} />}
      <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-3">
        <Fld label="Week" htmlFor="nt-week"><Input id="nt-week" inputMode="numeric" value={week} onChange={(e) => setWeek(e.target.value.replace(/\D/g, "").slice(0, 2))} /></Fld>
        <Fld label="Tags" htmlFor="nt-tags"><Input id="nt-tags" placeholder="unit2, lab" value={tags} onChange={(e) => setTags(e.target.value)} /></Fld>
      </div>
      <StateButton type="submit" state={busy ? "working" : "ready"} ready="Post" working="Posting" done="Posted" disabled={title.trim().length < 3} />
      {say(msg)}
    </form>
  );
}

// ------------------------------------------------------------ one thread
export function StaffThread({ id }: { id: number }) {
  const [t, setT] = useState<ThreadView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<Said>(null);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [tas, setTas] = useState<{ student_id: number; name: string }[]>([]);
  const [more, setMore] = useState<number | null>(null); // the reply whose rarer steps are shown
  const [ask, setAsk] = useState<{ what: "report" | "hide"; reply: number | null } | null>(null);
  const reload = useCallback(async () => {
    const r = await viewThread(id);
    if (!r.ok) { setErr(r.error); return; }
    setT(r.data);
    if (r.data.can_moderate) { const x = await courseTas(r.data.semester_id, r.data.course_id); setTas(x.ok ? x.data ?? [] : []); }
  }, [id]);
  useEffect(() => { let live = true; (async () => { if (live) await reload(); })(); return () => { live = false; }; }, [reload]);
  const act: Act = async (fn, done) => {
    setBusy(true); setMsg(null);
    const r = await fn();
    setBusy(false);
    setMsg(r.ok ? { ok: true, text: done } : { ok: false, text: r.error ?? "That did not work. Try again." });
    if (r.ok) await reload();
    return r.ok;
  };
  const back = { href: t ? `${BASE}?board=${keyOf(t)}` : BASE, label: "Course discussion" };
  if (err || !t) return <div><PageHead title="Course discussion" back={back} />{err ? <Note ok={false}>{err}</Note> : <Wait>Loading</Wait>}</div>;
  const assistants = new Set(tas.map((x) => x.student_id));
  const tell = async (why: string) => {
    if (!ask) return;
    if (ask.what === "report" ? await act(() => flag(t.id, ask.reply, why), "Reported to the teachers") : await act(() => moderate(null, ask.reply, "hide", why), "Reply hidden")) setAsk(null);
  };
  const small = (label: string, fn: () => void, on?: boolean) => <Btn size={28} className="bg-white!" aria-pressed={on} disabled={busy} onClick={fn}>{on && <Icon name="check" size={14} />}{label}</Btn>;
  const told = (reply: number | null) => ask && ask.reply === reply && (ask.what === "report" ? <Report busy={busy} send={tell} cancel={() => setAsk(null)} /> : <Why label="Hide it" busy={busy} send={tell} cancel={() => setAsk(null)} />);
  const posts = [
    { id: "q" as string | number, name: t.author, staffId: t.author_staff, studentId: t.author_student, at: istShort(t.created_at), body: t.body, after: (
      <div className="mt-2 space-y-3"><div className="flex flex-wrap items-center gap-1">
        {t.mine ? <span className="text-[13px]">Helpful to {t.upvotes}</span> : <>{small(`Helpful, ${t.upvotes}`, () => void act(() => vote(t.id, null), t.voted ? "Taken back" : "Marked as helpful"), t.voted)}<Btn size={28} kind="quiet" disabled={busy} onClick={() => setAsk({ what: "report", reply: null })}>Report</Btn></>}
      </div>{told(null)}</div>) },
    ...t.replies.map((r) => {
      const reported = t.flags.filter((f) => f.reply_id === r.id), rare = !r.mine || t.can_moderate;
      return {
        id: r.id as string | number, name: r.author, staffId: r.author_staff, studentId: r.author_student, at: istShort(r.created_at), reply: true, body: r.body ?? (r.hidden ? "Hidden by the teacher." : ""),
        mark: r.accepted ? <span className="kc-word"><Sign kind="ok" size={18} />Accepted answer</span> : r.staff ? <span className="text-[13px]">Teacher</span> : r.student_id && assistants.has(r.student_id) ? <span className="text-[13px]">Teaching assistant</span> : undefined,
        after: (
          <div className="mt-2 space-y-3">
            {r.hidden && r.body && <p className="text-[13px]">Hidden{r.hidden_reason ? `: ${r.hidden_reason}` : ""}</p>}
            {t.can_moderate && reported.length > 0 && <p className="kc-warn"><Icon name="warning-circle" size={18} /><span>Reported: {reported.map((f) => f.reason).join("; ")}</span></p>}
            <div className="flex flex-wrap items-center gap-1">
              {r.mine ? <span className="mr-2 text-[13px]">Helpful to {r.upvotes}</span> : small(`Helpful, ${r.upvotes}`, () => void act(() => vote(null, r.id), r.voted ? "Taken back" : "Marked as helpful"), r.voted)}
              {t.can_accept && !r.hidden && small(r.accepted ? "Not the answer" : "Mark as the answer", () => void act(() => acceptReply(r.id), r.accepted ? "No longer the answer" : "Marked as the answer"))}
              {t.can_moderate && reported.length > 0 && small("Dismiss report", () => void act(() => moderate(null, r.id, "dismiss"), "Report dismissed"))}
              {rare && more !== r.id && <Btn size={28} kind="quiet" aria-expanded={false} onClick={() => setMore(r.id)}>More</Btn>}
              {rare && more === r.id && <>
                {t.can_moderate && (r.hidden ? small("Show again", () => void act(() => moderate(null, r.id, "unhide"), "Shown again")) : small("Hide", () => setAsk({ what: "hide", reply: r.id })))}
                {t.can_moderate && r.student_id != null && (assistants.has(r.student_id)
                  ? <AskButton size={28} kind="danger" icon="trash" label="Remove as teaching assistant" ask={`Remove ${r.author} as teaching assistant?`} confirm="Remove" disabled={busy}
                      act={async () => { await act(() => setTa(t.semester_id, t.course_id, r.student_id!, false), "No longer a teaching assistant"); }} />
                  : small("Make teaching assistant", () => void act(() => setTa(t.semester_id, t.course_id, r.student_id!, true), "Made a teaching assistant for this course")))}
                {!r.mine && small("Report", () => setAsk({ what: "report", reply: r.id }))}
              </>}
            </div>
            {told(r.id)}
          </div>
        ),
      };
    }),
  ];
  const mine = t.flags.filter((f) => f.reply_id == null);
  return (
    <div>
      <PageHead title={t.title} back={back}>{t.can_moderate && <PanelButton kind="secondary" icon="settings" label="Manage this thread"><Manage t={t} act={act} busy={busy} msg={msg} tas={tas.map((x) => x.name)} /></PanelButton>}</PageHead>
      <FactBlocks facts={[["Course", t.course], ["Kind", `${KIND[t.kind] ?? t.kind}${t.week ? `, week ${t.week}` : ""}`], ["Seen by", t.section_only && "One section"], ["Tags", t.tags.join(", ")], ["Status", [t.pinned && "Pinned", t.closed ? "Closed" : t.accepted_reply_id ? "Answered" : t.kind === "doubt" && "Waiting for an answer"].filter(Boolean).join(", ")]]} />
      <div className="space-y-5">
        {t.can_moderate && mine.length > 0 && <div className="flex flex-wrap items-center gap-3"><p className="kc-warn"><Icon name="warning-circle" size={18} /><span>Reported: {mine.map((f) => f.reason).join("; ")}</span></p><Btn size={28} disabled={busy} onClick={() => void act(() => moderate(t.id, null, "dismiss"), "Report dismissed")}>Dismiss report</Btn></div>}
        {t.hidden && <p className="kc-warn"><Icon name="warning-circle" size={18} />Hidden by the teacher{t.hidden_reason ? `: ${t.hidden_reason}` : ""}.</p>}
        {t.locked && t.locked_until && <p>A graded question: replies open on {istLong(t.locked_until)}.{t.replies_held ? ` ${t.replies_held} ${t.replies_held === 1 ? "reply is" : "replies are"} held until then.` : ""}</p>}
        <Thread posts={posts} />
        {say(msg)}
        {t.can_reply ? (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void (async () => { if (await act(() => postReply(t.id, reply), "Replied")) setReply(""); })(); }}>
            <Fld label="Your reply" htmlFor="th-reply"><Textarea id="th-reply" rows={3} required maxLength={8000} value={reply} onChange={(e) => setReply(e.target.value)} /></Fld>
            <StateButton type="submit" state={busy ? "working" : "ready"} ready="Reply" working="Sending" done="Sent" disabled={!reply.trim()} />
          </form>
        ) : t.closed && <None>This thread is closed.</None>}
      </div>
    </div>
  );
}

function Manage({ t, act, busy, msg, tas }: { t: ThreadView; act: Act; busy: boolean; msg: Said; tas: string[] }) {
  const [until, setUntil] = useState("");
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap gap-2">
        <Btn disabled={busy} onClick={() => void act(() => moderate(t.id, null, t.pinned ? "unpin" : "pin"), t.pinned ? "Unpinned" : "Pinned to the top")}>{t.pinned ? "Unpin" : "Pin to the top"}</Btn>
        <Btn disabled={busy} onClick={() => void act(() => moderate(t.id, null, t.closed ? "open" : "close"), t.closed ? "Opened" : "Closed")}>{t.closed ? "Open again" : "Close for replies"}</Btn>
        {t.hidden && <Btn disabled={busy} onClick={() => void act(() => moderate(t.id, null, "unhide"), "Shown again")}>Show again</Btn>}
      </div>
      {t.locked ? <Btn className="self-start" disabled={busy} onClick={() => void act(() => moderate(t.id, null, "unlock"), "Replies open")}>Open replies now</Btn> : (
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void act(() => moderate(t.id, null, "lock", undefined, istInputToIso(until)), "Replies held until then"); }}>
          <Fld label="Hold replies until" htmlFor="mo-until" hint="For graded work"><Input id="mo-until" type="datetime-local" required value={until} onChange={(e) => setUntil(e.target.value)} /></Fld>
          <Btn type="submit" className="self-start" disabled={busy || !until}>Hold replies</Btn>
        </form>
      )}
      {!t.hidden && <div><h3 className="mb-3 text-[15.5px] font-semibold">Hide this thread</h3><Why label="Hide it" busy={busy} send={(why) => void act(() => moderate(t.id, null, "hide", why), "Hidden")} /></div>}
      {tas.length > 0 && <div><h3 className="mb-2 text-[15.5px] font-semibold">Teaching assistants</h3><p>{tas.join(", ")}</p></div>}
      {say(msg)}
    </div>
  );
}

/** The writer sees the reason, so it is asked for first. */
function Why({ label, busy, send, cancel }: { label: string; busy: boolean; send: (why: string) => void; cancel?: () => void }) {
  const [why, setWhy] = useState("");
  return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); send(why.trim()); }}>
      <Input required minLength={3} maxLength={300} aria-label="Reason, the writer sees it" placeholder="Reason, the writer sees it" className="min-w-0 flex-1 bg-white" value={why} onChange={(e) => setWhy(e.target.value)} />
      <Btn type="submit" disabled={busy || why.trim().length < 3}>{label}</Btn>
      {cancel && <Btn kind="quiet" onClick={cancel}>Cancel</Btn>}
    </form>
  );
}
