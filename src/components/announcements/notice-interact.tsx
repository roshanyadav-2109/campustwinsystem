"use client";
import { useEffect, useState, useTransition } from "react";
import type { NoticeExtra } from "@/lib/notice-types";
import {
  addNoticeComment, closeNoticePoll, getNoticeComments, getNoticeReaders, markNoticeRead, moderateNoticeComment, reactToNotice, voteInNotice,
  type NoticeComment, type NoticeReaders,
} from "@/app/dashboard/announcements/notice-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";

const btn = "rounded-sm border px-2.5 py-1 text-[13px] font-medium";

// Under an open notice: reactions, the poll, comments, and (for the sender) who has read it.
export function NoticeInteract({ id, extra, onChanged }: { id: number; extra: NoticeExtra; onChanged: (patch: Partial<NoticeExtra>) => void }) {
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

  return (
    <div className="mt-4 space-y-4 border-t border-hair pt-3">
      {extra.reactions && (
        <div className="flex flex-wrap items-center gap-2">
          {extra.can ? (
            <>
              <button type="button" disabled={pending} onClick={() => react("like")} aria-pressed={extra.mine === "like"}
                className={`${btn} ${extra.mine === "like" ? "border-ink-900 bg-ink-900 text-white" : "border-hair bg-white text-ink-900 hover:bg-panel"}`}>Like {extra.like}</button>
              <button type="button" disabled={pending} onClick={() => react("ack")} aria-pressed={extra.mine === "ack"}
                className={`${btn} ${extra.mine === "ack" ? "border-ink-900 bg-ink-900 text-white" : "border-hair bg-white text-ink-900 hover:bg-panel"}`}>Got it {extra.ack}</button>
            </>
          ) : <span className="text-[13px] text-ink-700">{extra.like} liked, {extra.ack} got it</span>}
        </div>
      )}
      {extra.poll && <Poll id={id} extra={extra} onChanged={onChanged} />}
      {extra.comments && <Comments id={id} extra={extra} onChanged={onChanged} />}
      {extra.sender && <Readers id={id} />}
      {err && <p role="alert" className="text-[13px] font-medium text-down">{err}</p>}
    </div>
  );
}

function Poll({ id, extra, onChanged }: { id: number; extra: NoticeExtra; onChanged: (p: Partial<NoticeExtra>) => void }) {
  const p = extra.poll!;
  const [pick, setPick] = useState<number[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const voted = p.voted.length > 0;
  const total = Math.max(1, ...p.options.map((o) => o.count ?? 0));
  const canVote = extra.can && !voted && !p.closed;
  const toggle = (oid: number) => setPick((cur) => (p.multiple ? (cur.includes(oid) ? cur.filter((x) => x !== oid) : [...cur, oid]) : [oid]));
  function vote() {
    setErr(null);
    start(async () => {
      const r = await voteInNotice(id, pick);
      if (!r.ok) { setErr(r.error); return; }
      // the count appears after the next load when the results are held back; show own answer now
      onChanged({ poll: { ...p, voted: pick, show: p.show || p.results === "after_vote", options: p.options.map((o) => ({ ...o, count: p.results === "after_vote" || p.show ? (o.count ?? 0) + (pick.includes(o.id) ? 1 : 0) : o.count })) } });
    });
  }
  return (
    <div className="space-y-1.5">
      <div className="text-[13px] font-semibold text-ink-900">Poll{p.multiple ? " (choose any)" : ""}{p.closed ? " (closed)" : ""}</div>
      <ul className="space-y-1.5">
        {p.options.map((o) => (
          <li key={o.id}>
            {canVote ? (
              <label className="flex items-center gap-2 text-[14px] text-ink-900">
                <input type={p.multiple ? "checkbox" : "radio"} name={`poll-${id}`} checked={pick.includes(o.id)} onChange={() => toggle(o.id)} /> {o.label}
              </label>
            ) : (
              <div className="text-[14px] text-ink-900">
                <div className="flex justify-between gap-3"><span>{o.label}{p.voted.includes(o.id) ? " (your answer)" : ""}</span>{p.show && o.count != null && <span className="tabular-nums">{o.count}</span>}</div>
                {p.show && o.count != null && <div className="mt-0.5 h-1.5 rounded-full bg-panel"><div className="h-1.5 rounded-full bg-[#2a5ee0]" style={{ width: `${(100 * o.count) / total}%` }} /></div>}
              </div>
            )}
          </li>
        ))}
      </ul>
      {canVote && <Button size="sm" disabled={pending || pick.length === 0} onClick={vote}>Vote</Button>}
      {!canVote && !p.show && <p className="text-[12px] text-ink-500">{voted ? "Results show when the poll closes." : p.closed ? "" : "Results show after you vote."}</p>}
      {p.show && p.voters != null && <p className="text-[12px] text-ink-500">{p.voters} {p.voters === 1 ? "person has" : "people have"} voted.</p>}
      {extra.sender && !p.closed && <button type="button" className="text-[12px] font-medium text-[#2a5ee0] hover:underline" onClick={() => start(async () => { const r = await closeNoticePoll(id); if (r.ok) onChanged({ poll: { ...p, closed: true, show: true } }); else setErr(r.error); })}>Close the poll now</button>}
      {err && <p role="alert" className="text-[13px] font-medium text-down">{err}</p>}
    </div>
  );
}

function Comments({ id, extra, onChanged }: { id: number; extra: NoticeExtra; onChanged: (p: Partial<NoticeExtra>) => void }) {
  const [list, setList] = useState<NoticeComment[] | null>(null);
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const load = () => getNoticeComments(id).then((r) => { if (r.ok) setList(r.data); else setErr(r.error); });
  useEffect(() => { void load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = list?.filter((c) => !c.hidden).length ?? extra.comment_count;
  return (
    <div className="space-y-2">
      <div className="text-[13px] font-semibold text-ink-900">Comments ({shown})</div>
      <ul className="space-y-2">
        {(list ?? []).map((c) => (
          <li key={c.id} className={`rounded-sm border border-hair px-2.5 py-1.5 text-[13px] ${c.hidden ? "bg-panel text-ink-500" : "text-ink-900"}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">{c.name}{c.hidden ? " (hidden)" : ""}</span>
              {extra.sender && (
                <span className="flex gap-3 text-[12px]">
                  <button type="button" className="font-medium text-[#2a5ee0] hover:underline" disabled={pending}
                    onClick={() => start(async () => { await moderateNoticeComment(c.id, c.hidden ? "show" : "hide"); await load(); })}>{c.hidden ? "Show" : "Hide"}</button>
                  <button type="button" className="font-medium text-down hover:underline" disabled={pending}
                    onClick={() => start(async () => { await moderateNoticeComment(c.id, "delete"); await load(); })}>Delete</button>
                </span>
              )}
            </div>
            <p className="whitespace-pre-wrap">{c.body}</p>
          </li>
        ))}
      </ul>
      {extra.can ? (
        <div className="flex gap-2">
          <Input aria-label="Write a comment" maxLength={500} className="h-9 flex-1 text-[13px]" placeholder="Write a comment" value={text} onChange={(e) => setText(e.target.value)} />
          <Button size="sm" disabled={pending || !text.trim()} onClick={() => start(async () => {
            setErr(null);
            const r = await addNoticeComment(id, text);
            if (!r.ok) { setErr(r.error); return; }
            setText(""); await load(); onChanged({ comment_count: extra.comment_count + 1 });
          })}>Post</Button>
        </div>
      ) : <p className="text-[12px] text-ink-500">Comments are for students and staff.</p>}
      {err && <p role="alert" className="text-[13px] font-medium text-down">{err}</p>}
    </div>
  );
}

function Readers({ id }: { id: number }) {
  const [data, setData] = useState<NoticeReaders | null>(null);
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { getNoticeReaders(id).then((r) => { if (r.ok) setData(r.data); else setErr(r.error); }); }, [id]);
  if (err) return <p className="text-[12px] text-ink-500">{err}</p>;
  if (!data) return <p className="text-[12px] text-ink-500">Counting readers</p>;
  return (
    <div className="text-[13px] text-ink-900">
      <div>Read by <b>{data.read}</b> of <b>{data.total}</b> students
        {data.unread.length > 0 && <button type="button" className="ml-3 font-medium text-[#2a5ee0] hover:underline" onClick={() => setOpen((o) => !o)}>{open ? "Hide" : "Who has not read"}</button>}
      </div>
      {open && (
        <ul className="mt-1.5 max-h-40 columns-2 overflow-y-auto rounded-sm border border-hair px-2.5 py-1.5 text-[12px]">
          {data.unread.map((u) => <li key={u.id}>{u.name} <span className="text-ink-500">{u.admission_no}</span></li>)}
          {data.total - data.read > data.unread.length && <li className="text-ink-500">and {data.total - data.read - data.unread.length} more</li>}
        </ul>
      )}
    </div>
  );
}
