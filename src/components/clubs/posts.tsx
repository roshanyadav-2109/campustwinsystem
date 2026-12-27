"use client";
// The club's posts as a workspace chat (owner, 28 Dec 2026): oldest at the top, the newest by the writing box at the bottom, a day
// between days, and one face for messages the same person sends in a row. Who may write is decided in the database (club_post_add):
// the teachers in charge, the office and the office bearers. New messages are fetched while the page is in front.
import { useCallback, useEffect, useRef, useState } from "react";
import { addPost, clubPosts, removePost } from "@/app/dashboard/clubs/actions";
import { day } from "@/components/student/records";
import { Icon } from "@/ui/icon";
import { ConfirmDialog } from "@/ui/kit";
import { Face, IconBtn, Note } from "@/ui/parts";
import { StaffFace, StudentFace } from "@/ui/student-name";
import type { Act } from "./club";
import type { Club, Post } from "./types";

const EVERY = 20_000;     // how often new messages are looked for
const TOGETHER = 5 * 60_000; // messages this close, from one person, stand under one name
const clock = (at: string) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }).format(new Date(at));
const dayKey = (at: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(at));
const whose = (p: Post) => `${p.by_staff ?? ""}/${p.by_student ?? ""}`;

function Pic({ p }: { p: Post }) {
  const name = p.by ?? "Left the institution";
  return p.by_staff ? <StaffFace id={p.by_staff} name={name} size={40} /> : p.by_student ? <StudentFace id={p.by_student} name={name} size={40} /> : <Face name={name} size={40} />;
}

export function Posts({ club, act }: { club: Club; act: Act }) {
  const [fresh, setFresh] = useState<Post[] | null>(null);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [no, setNo] = useState<string | null>(null);
  const [gone, setGone] = useState<number | null>(null);
  const list = useRef<HTMLDivElement>(null), box = useRef<HTMLTextAreaElement>(null);
  const may = !club.closed && (club.can_write || club.can_manage);
  const posts = [...(fresh ?? club.posts ?? [])].reverse(); // the database sends the newest first
  const last = posts[posts.length - 1]?.id;

  const look = useCallback(async () => { const p = await clubPosts(club.id).catch(() => null); if (p) setFresh(p); }, [club.id]);
  useEffect(() => {
    const tick = () => { if (document.visibilityState === "visible") void look(); };
    const t = setInterval(tick, EVERY);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", tick); };
  }, [look]);
  useEffect(() => { const el = list.current; if (el) el.scrollTop = el.scrollHeight; }, [last]);
  useEffect(() => { const el = box.current; if (el) { el.style.height = "auto"; el.style.height = `${Math.min(el.scrollHeight, 180)}px`; } }, [body]);

  const send = async () => {
    const text = body.trim();
    if (!text || sending) return;
    setSending(true); setNo(null);
    const r = await addPost(club.id, text).catch(() => ({ ok: false as const, error: "The message was not sent. Check your connection and try again." }));
    if (r.ok) { setBody(""); await look(); } else setNo(r.error);
    setSending(false);
    box.current?.focus();
  };

  return (
    <section className="chat" aria-label={`Posts of ${club.name}`}>
      <div ref={list} className="chat-list" role="log" tabIndex={0} aria-label="Messages">
        {!posts.length && <p className="chat-none">No messages yet.</p>}
        {posts.map((p, i) => {
          const before = posts[i - 1], newDay = !before || dayKey(before.at) !== dayKey(p.at);
          const same = !newDay && whose(before) === whose(p) && whose(p) !== "/" && Date.parse(p.at) - Date.parse(before.at) < TOGETHER;
          return (
            <div key={p.id}>
              {newDay && <p className="chat-day"><span>{day(p.at)}</span></p>}
              <article className="chat-msg" data-same={same ? "" : undefined}>
                {same ? <time dateTime={p.at}>{clock(p.at)}</time> : <Pic p={p} />}
                <div>
                  {!same && <header><b>{p.by ?? "Left the institution"}</b>{p.by_staff && <span className="chat-role">Teacher</span>}<time dateTime={p.at}>{clock(p.at)}</time></header>}
                  <p>{p.body}</p>
                </div>
                {p.can_remove && !club.closed && <span className="chat-act"><IconBtn icon="trash" label="Remove message" disabled={act.pending} onClick={() => { act.setProblem(null); setGone(p.id); }} /></span>}
              </article>
            </div>
          );
        })}
      </div>
      {no && <div className="px-5 pb-3"><Note ok={false}>{no}</Note></div>}
      {may ? (
        <form noValidate className="chat-write" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <textarea ref={box} rows={1} maxLength={3000} value={body} aria-label={`Message ${club.name}`} placeholder={`Message ${club.name}`} onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }} />
          <button type="submit" aria-label="Send" disabled={sending || !body.trim()}><Icon name="paper-plane-tilt" size={20} /></button>
        </form>
      ) : <p className="chat-read">{club.closed ? "This club is closed." : "Teachers and office bearers write here."}</p>}
      <ConfirmDialog open={gone !== null} title="Remove this message?" confirm="Remove" busy={act.pending} error={act.problem} onClose={() => setGone(null)}
        onConfirm={() => gone !== null && act.run(() => removePost(gone), () => { setGone(null); void look(); })} />
    </section>
  );
}
