"use client";
// Announcements as a student or a parent reads them: what is new, urgent or due, then one table. A notice opens in the side
// panel with its picture, reactions, poll and comments. The staff's board (posting, readers, moderation) is announcements-grid.tsx.
import { useEffect, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import Link from "@/components/ui/hover-link";
import { cldImage } from "@/lib/cloudinary-url";
import type { Deadline, NoticeExtra } from "@/lib/notice-types";
import {
  addNoticeComment, getNoticeComments, markNoticeRead, reactToNotice, voteInNotice, type NoticeComment,
} from "@/app/dashboard/announcements/notice-actions";
import { PageHead } from "@/ui/parts";
import { Bar, Choices, Icon, Insight, InsightRow } from "@/ui/kit";
import { Facts, PanelButton, Records, type RecordRow } from "@/components/student/records";

export type StudentNotice = { id: number; from: string; date: string; time: string; title: string; body: string; audience: string; imageUrl?: string | null; extra: NoticeExtra | null };
type DueLine = Deadline & { day: string; left: string };
const KIND: Record<Deadline["kind"], string> = { fee: "Fee", homework: "Homework", exam: "Exam form", window: "Window" };
const LABEL = { urgent: "Urgent", important: "Important" } as const;
const canVote = (e: NoticeExtra | null) => !!e?.poll && e.can && !e.poll.voted.length && !e.poll.closed;
const Warn = ({ children }: { children: React.ReactNode }) => <p role="alert" className="kc-warn"><Icon name="warning-circle" size={18} />{children}</p>;

export function StudentNotices({ title, items, deadlines }: { title: string; items: StudentNotice[]; deadlines: DueLine[] }) {
  // what the person does in an open notice (a like, a vote, a comment) shows in the table straight away
  const [live, setLive] = useState<Record<number, Partial<NoticeExtra>>>({});
  const all = items.map((a) => (a.extra ? { ...a, extra: { ...a.extra, ...live[a.id] } } : a));
  const fresh = all.filter((a) => a.extra && !a.extra.read), urgent = all.filter((a) => a.extra?.label === "urgent"), polls = all.filter((a) => canVote(a.extra));
  const marked = all.some((a) => a.extra?.label || a.extra?.poll);

  const rows: RecordRow[] = all.map((a) => {
    const e = a.extra, isNew = !!e && !e.read;
    return {
      id: a.id, name: a.title, group: a.date, find: `${a.body} ${a.from} ${a.audience}`,
      tags: { show: [isNew && "new", e?.label, e?.poll && "polls"].filter(Boolean).join("|") },
      cells: [a.date, <span key="t" className={isNew ? "font-semibold" : undefined}>{a.title}</span>, a.from, a.audience,
        ...(marked ? [e?.label === "urgent" ? <span key="l" className="kc-word"><Icon name="warning-circle" size={18} />Urgent</span> : e?.label ? LABEL[e.label] : e?.poll ? "Poll" : ""] : []),
        isNew ? <b key="n" className="font-semibold">New</b> : e ? "Read" : ""],
      body: (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- Cloudinary already serves a sized image */}
          {a.imageUrl && <img src={cldImage(a.imageUrl, "c_limit,w_1000,q_auto,f_auto")} alt="" className="w-full rounded-[8px] object-contain" />}
          <p className="whitespace-pre-wrap text-[14px] leading-[22px] text-ink-900">{a.body}</p>
          <Facts facts={[["From", a.from], ["For", a.audience], ["Sent", `${a.date}, ${a.time}`], ["Label", e?.label && LABEL[e.label]]]} />
          {e && <Answer id={a.id} extra={e} onChanged={(patch) => setLive((cur) => ({ ...cur, [a.id]: { ...cur[a.id], ...patch } }))} />}
        </>
      ),
    };
  });

  return (
    <div>
      <PageHead title={title}>
        {deadlines.length > 0 && <PanelButton kind="secondary" label="Deadlines" title="Due in the next 30 days"><ul className="space-y-2">{deadlines.map((d, i) => <li key={i}><Due d={d} /></li>)}</ul></PanelButton>}
      </PageHead>
      {(items.length > 0 || deadlines.length > 0) && (
        <InsightRow>
          <Insight title="New" figure={fresh.length} word={fresh.length === 1 ? "announcement" : "announcements"} />
          {urgent.length > 0 && <Insight title="Urgent" figure={urgent.length} bad><p className="line-clamp-2">{urgent[0].title}</p></Insight>}
          {polls.length > 0 && <Insight title="Polls to answer" figure={polls.length}><p className="line-clamp-2">{polls[0].title}</p></Insight>}
          {deadlines[0] ? (
            <Insight title="Next deadline" figure={deadlines[0].day} word={deadlines[0].left}>
              <Link href={deadlines[0].link} className="line-clamp-2 underline underline-offset-3">{deadlines[0].title}</Link>
            </Insight>
          ) : <Insight title="Deadlines" figure={0} word="in the next 30 days" />}
        </InsightRow>
      )}
      <Records label={title} rows={rows} search="Search announcements" none="No announcements yet."
        columns={[{ label: "Date", width: "13%" }, { label: "Announcement" }, { label: "From", width: "17%" }, { label: "For", width: "18%", wide: true }, ...(marked ? [{ label: "Label", width: "12%" }] : []), { label: "Status", width: "9%" }]}
        filters={[{ key: "show", label: "Show", options: [{ value: "", label: "All" }, { value: "new", label: "New" }, ...(urgent.length ? [{ value: "urgent", label: "Urgent" }] : []),
          ...(all.some((a) => a.extra?.label === "important") ? [{ value: "important", label: "Important" }] : []), ...(all.some((a) => a.extra?.poll) ? [{ value: "polls", label: "Polls" }] : [])] }]} />
    </div>
  );
}

function Due({ d }: { d: DueLine }) {
  return (
    <Link href={d.link} className="flex items-start gap-3 rounded-[8px] bg-panel px-4 py-3 text-[14px] text-ink-900 hover:bg-[#e9e9e9]">
      <span className="min-w-0 flex-1"><b className="block font-semibold">{d.title}</b><span className="block text-[13px]">{KIND[d.kind]}{d.who ? `, ${d.who}` : ""}</span></span>
      <span className="shrink-0 text-right"><b className="block font-semibold">{d.day}</b><span className="block text-[13px]">{d.left}</span></span>
    </Link>
  );
}

// ---------------------------------------------------------------- under an open notice
type Part = { id: number; extra: NoticeExtra; onChanged: (patch: Partial<NoticeExtra>) => void };

function Answer({ id, extra, onChanged }: Part) {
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
    <>
      {extra.reactions && (extra.can ? (
        <div className="ct-seg flex gap-2" role="group" aria-label="Reactions">
          <button type="button" disabled={pending} aria-pressed={extra.mine === "like"} onClick={() => react("like")}>Like {extra.like}</button>
          <button type="button" disabled={pending} aria-pressed={extra.mine === "ack"} onClick={() => react("ack")}>Got it {extra.ack}</button>
        </div>
      ) : <Facts facts={[["Liked", extra.like], ["Got it", extra.ack]]} />)}
      {extra.poll && <Poll id={id} extra={extra} onChanged={onChanged} />}
      {extra.comments && <Comments id={id} extra={extra} onChanged={onChanged} />}
      {err && <Warn>{err}</Warn>}
    </>
  );
}

function Poll({ id, extra, onChanged }: Part) {
  const p = extra.poll!;
  const [pick, setPick] = useState<number[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const total = Math.max(1, ...p.options.map((o) => o.count ?? 0));
  const vote = () => start(async () => {
    setErr(null);
    const r = await voteInNotice(id, pick);
    if (!r.ok) { setErr(r.error); return; }
    // the count appears after the next load when the results are held back; show own answer now
    onChanged({ poll: { ...p, voted: pick, show: p.show || p.results === "after_vote", options: p.options.map((o) => ({ ...o, count: p.results === "after_vote" || p.show ? (o.count ?? 0) + (pick.includes(o.id) ? 1 : 0) : o.count })) } });
  });
  return (
    <section className="space-y-3" aria-label="Poll">
      <h3 className="t-h3 text-ink-900">{p.closed ? "Poll, closed" : p.multiple ? "Poll, choose any" : "Poll"}</h3>
      {canVote(extra) ? (
        <>
          <Choices label="Poll" many={p.multiple} options={p.options.map((o) => ({ value: String(o.id), label: o.label }))} value={pick.map(String)} onChange={(v) => setPick(v.map(Number))} />
          <Button disabled={pending || pick.length === 0} onClick={vote}>{pending ? "Sending" : "Vote"}</Button>
        </>
      ) : (
        <ul className="space-y-3">
          {p.options.map((o) => (
            <li key={o.id}>
              <span className="flex justify-between gap-3 text-[14px] text-ink-900">
                <span className={p.voted.includes(o.id) ? "font-semibold" : undefined}>{o.label}{p.voted.includes(o.id) ? ", your answer" : ""}</span>
                {p.show && o.count != null && <b className="font-semibold tabular-nums">{o.count}</b>}
              </span>
              {p.show && o.count != null && <Bar pct={(100 * o.count) / total} label={`${o.label}: ${o.count}`} />}
            </li>
          ))}
        </ul>
      )}
      {!canVote(extra) && !p.show && !p.closed && <p className="text-[13px] text-ink-900">{p.voted.length ? "Results show when the poll closes." : "Results show after you vote."}</p>}
      {p.show && p.voters != null && <p className="text-[13px] text-ink-900">{p.voters} {p.voters === 1 ? "person has" : "people have"} voted.</p>}
      {err && <Warn>{err}</Warn>}
    </section>
  );
}

function Comments({ id, extra, onChanged }: Part) {
  const [list, setList] = useState<NoticeComment[] | null>(null);
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const load = () => getNoticeComments(id).then((r) => { if (r.ok) setList(r.data); else setErr(r.error); });
  useEffect(() => { void load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = (list ?? []).filter((c) => !c.hidden);
  return (
    <section className="space-y-3" aria-label="Comments">
      <h3 className="t-h3 text-ink-900">Comments</h3>
      {shown.length > 0 && (
        <ul className="space-y-2">
          {shown.map((c) => <li key={c.id} className="rounded-[8px] bg-panel px-4 py-3 text-[14px] text-ink-900"><b className="font-semibold">{c.name}</b><p className="whitespace-pre-wrap">{c.body}</p></li>)}
        </ul>
      )}
      {extra.can ? (
        <form className="space-y-3" onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            setErr(null);
            const r = await addNoticeComment(id, text);
            if (!r.ok) { setErr(r.error); return; }
            setText(""); await load(); onChanged({ comment_count: extra.comment_count + 1 });
          });
        }}>
          <Textarea aria-label="Write a comment" placeholder="Write a comment" rows={2} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
          <Button variant="subtle" type="submit" disabled={pending || !text.trim()}>{pending ? "Posting" : "Post"}</Button>
        </form>
      ) : shown.length === 0 && <p className="text-[13px] text-ink-900">No comments yet.</p>}
      {err && <Warn>{err}</Warn>}
    </section>
  );
}
