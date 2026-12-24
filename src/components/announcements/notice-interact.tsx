"use client";
import { useEffect, useState, useTransition } from "react";
import type { NoticeExtra } from "@/lib/notice-types";
import {
  addNoticeComment, closeNoticePoll, getNoticeComments, getNoticeReaders, markNoticeRead, moderateNoticeComment, reactToNotice,
  type NoticeComment, type NoticeReaders,
} from "@/app/dashboard/announcements/notice-actions";
import { Facts } from "@/components/student/record-list";
import { Btn, Note, Textarea } from "@/ui/parts";
import { Bar } from "@/ui/kit";
import { Poll } from "./student-notices";

type Part = { id: number; extra: NoticeExtra; onChanged: (patch: Partial<NoticeExtra>) => void };

// Under an open notice: who has read it (for the sender), reactions, the poll and comments.
export function NoticeInteract({ id, extra, onChanged }: Part) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  // opening a notice counts as reading it
  useEffect(() => { if (!extra.read) { void markNoticeRead(id); onChanged({ read: true }); } }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  function react(kind: "like" | "ack") {
    setErr(null);
    const next = extra.mine === kind ? null : kind;
    start(async () => {
      const r = await reactToNotice(id, next);
      if (!r.ok) { setErr(r.error); return; }
      const d = (k: "like" | "ack") => (extra.mine === k ? -1 : 0) + (next === k ? 1 : 0);
      onChanged({ mine: next, like: extra.like + d("like"), ack: extra.ack + d("ack") });
    });
  }
  const p = extra.poll;
  return (
    <>
      {extra.sender && <Readers id={id} />}
      {extra.reactions && (extra.can ? (
        <div className="ct-seg flex gap-2" role="group" aria-label="Reactions">
          <button type="button" disabled={pending} aria-pressed={extra.mine === "like"} onClick={() => react("like")}>Like {extra.like}</button>
          <button type="button" disabled={pending} aria-pressed={extra.mine === "ack"} onClick={() => react("ack")}>Got it {extra.ack}</button>
        </div>
      ) : <Facts facts={[["Liked", extra.like], ["Got it", extra.ack]]} />)}
      {p && <Poll id={id} extra={extra} onChanged={onChanged} />}
      {p && extra.sender && !p.closed && <Btn disabled={pending} onClick={() => start(async () => { setErr(null); const r = await closeNoticePoll(id); if (r.ok) onChanged({ poll: { ...p, closed: true, show: true } }); else setErr(r.error); })}>Close the poll now</Btn>}
      {extra.comments && <Comments id={id} extra={extra} onChanged={onChanged} />}
      {err && <Note ok={false}>{err}</Note>}
    </>
  );
}

function Comments({ id, extra, onChanged }: Part) {
  const [list, setList] = useState<NoticeComment[] | null>(null);
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const load = () => getNoticeComments(id).then((r) => { if (r.ok) setList(r.data); else setErr(r.error); });
  useEffect(() => { void load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = (c: NoticeComment, what: "show" | "hide" | "delete") => start(async () => { await moderateNoticeComment(c.id, what); await load(); });
  return (
    <section className="space-y-3" aria-label="Comments">
      <h3 className="text-[16px] font-semibold">Comments</h3>
      {list?.length === 0 && <p>None yet.</p>}
      <ul className="space-y-2">{(list ?? []).map((c) => (
        <li key={c.id} className="rounded-[8px] bg-panel px-4 py-3"><div className="flex flex-wrap items-center gap-2"><b className="mr-auto font-semibold">{c.name}{c.hidden ? " (hidden)" : ""}</b>
          {extra.sender && <><Btn size={28} disabled={pending} onClick={() => act(c, c.hidden ? "show" : "hide")}>{c.hidden ? "Show" : "Hide"}</Btn><Btn size={28} disabled={pending} onClick={() => act(c, "delete")}>Delete</Btn></>}</div>
          <p className="whitespace-pre-wrap">{c.body}</p></li>))}</ul>
      {extra.can ? (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); start(async () => {
          setErr(null);
          const r = await addNoticeComment(id, text);
          if (!r.ok) { setErr(r.error); return; }
          setText(""); await load(); onChanged({ comment_count: extra.comment_count + 1 });
        }); }}>
          <Textarea aria-label="Write a comment" placeholder="Write a comment" rows={2} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
          <Btn type="submit" disabled={pending || !text.trim()}>{pending ? "Posting" : "Post"}</Btn>
        </form>
      ) : <p>Comments are for students and staff.</p>}
      {err && <Note ok={false}>{err}</Note>}
    </section>
  );
}

function Readers({ id }: { id: number }) {
  const [data, setData] = useState<NoticeReaders | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { getNoticeReaders(id).then((r) => { if (r.ok) setData(r.data); else setErr(r.error); }); }, [id]);
  if (err) return <Note ok={false}>{err}</Note>;
  if (!data) return <p role="status">Counting readers</p>;
  const more = data.total - data.read - data.unread.length;
  return (
    <section className="space-y-3 rounded-[8px] bg-panel p-4">
      <p>Read by <b className="font-semibold">{data.read}</b> of <b className="font-semibold">{data.total}</b> students</p>
      <Bar pct={data.total ? (100 * data.read) / data.total : 0} label={`${data.read} of ${data.total} students have read it`} />
      {data.unread.length > 0 && <details><summary className="cursor-pointer font-semibold">Who has not read it</summary>
        <ul className="mt-2 max-h-60 space-y-1 overflow-y-auto">{data.unread.map((u) => <li key={u.id} className="flex justify-between gap-3"><span>{u.name}</span><span className="tabular-nums">{u.admission_no}</span></li>)}{more > 0 && <li>and {more} more</li>}</ul></details>}
    </section>
  );
}
