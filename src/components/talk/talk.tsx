"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/empty";
import { talkHome, listThreads, postThread, markAllRead, talkPath, type Home, type ThreadRow } from "@/lib/talk-live";
import { MentionBox, toTokens, type Picked } from "@/components/talk/mention-box";

export type Msg = { ok: boolean; text: string } | null;
export function Note({ m }: { m: Msg }) {
  if (!m) return null;
  return <span role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</span>;
}
export const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
export const chip = (on: boolean) => `rounded-sm border px-2.5 py-1 text-[13px] ${on ? "border-ink-900 bg-ink-900 text-white" : "border-hair bg-white text-ink-700 hover:bg-panel"}`;
export const tagChip = (campus: boolean) => `inline-block rounded-sm px-1.5 py-0.5 text-[11.5px] ${campus ? "bg-[#EBF3FC] text-[#0F6CBD]" : "bg-panel text-ink-700"}`;

/** Post text as written: paragraphs kept, https links made clickable, @mentions shown as names; never rendered as HTML. */
export function Body({ text, people = {} }: { text: string; people?: Record<string, string> }) {
  const parts = text.split(/(https:\/\/[^\s<>"']+|@\[(?:sf|st):\d{1,12}\])/g);
  return (
    <p className="whitespace-pre-wrap break-words text-[14px] leading-6 text-ink-900">
      {parts.map((p, i) => {
        if (i % 2 === 0) return <span key={i}>{p}</span>;
        if (p.startsWith("@[")) return <b key={i} className="font-semibold text-[#0F6CBD]">@{people[p.slice(2, -1)] ?? "someone"}</b>;
        return <a key={i} href={p} target="_blank" rel="noopener noreferrer nofollow" className="text-[#0F6CBD] underline">{p}</a>;
      })}
    </p>
  );
}

export function Banner({ home }: { home: Home }) {
  return (
    <div className="rounded-sm border border-hair bg-white px-4 py-3" style={{ borderTop: `3px solid ${home.space.color || "#0F6CBD"}` }}>
      <h1 className="text-[22px] font-semibold text-ink-900">{home.space.name}</h1>
      <p className="mt-0.5 text-[13px] text-ink-500">{home.space.description || (home.space.university
        ? "The community of every campus: ask, share and discuss. Add a campus tag so the right people see it."
        : "The community of the institution: ask, share and discuss with students and staff.")}</p>
    </div>
  );
}

// TALK home: categories, campus filter, Latest / Top / Unanswered, search, tags, and a new-thread box.
export function TalkHome() {
  const [home, setHome] = useState<Home | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    talkHome().then((r) => { if (!live) return; if (r.ok) setHome(r.data); else setErr(r.error); });
    return () => { live = false; };
  }, []);
  if (err) return <EmptyState art="nothing-yet" title="TALK is not available" hint={err} />;
  if (!home) return <p className="text-[13px] text-ink-500">Opening TALK...</p>;
  if (!home.me.allowed) return <div className="space-y-3"><Banner home={home} /><EmptyState art="nothing-yet" title="Not open to you" hint={home.me.reason} /></div>;
  return <Board home={home} />;
}

function Board({ home }: { home: Home }) {
  const router = useRouter();
  const [category, setCategory] = useState<number | null>(null);
  const [campus, setCampus] = useState<number | null>(null);
  const [tag, setTag] = useState<number | null>(null);
  const [sort, setSort] = useState("latest");
  const [filter, setFilter] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<ThreadRow[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<Msg>(null);
  const [composing, setComposing] = useState(false);
  const load = useCallback(async (offset: number) => {
    setLoading(true);
    const r = await listThreads({ category, tag, campus, sort, q: query, filter, offset });
    setLoading(false);
    if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
    const got = r.data ?? [];
    setRows((old) => (offset ? [...old, ...got] : got));
    setMore(got.length === 25);
  }, [category, tag, campus, sort, query, filter]);
  useEffect(() => { let live = true; (async () => { if (live) await load(0); })(); return () => { live = false; }; }, [load]);
  // fresh threads when coming back to the tab
  useEffect(() => {
    const on = () => { if (document.visibilityState === "visible") void load(0); };
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, [load]);
  const myCampus = home.campuses.find((c) => c.mine);
  const tagName = tag ? home.tags.find((t) => t.id === tag)?.name ?? null : null;
  return (
    <div className="space-y-3">
      <Banner home={home} />
      <div className="flex flex-wrap items-center gap-1.5" role="navigation" aria-label="Categories">
        <button type="button" className={chip(category === null)} onClick={() => setCategory(null)}>All categories</button>
        {home.categories.map((c) => <button key={c.id} type="button" className={chip(category === c.id)} onClick={() => setCategory(c.id)}>{c.name}{c.threads ? ` (${c.threads})` : ""}</button>)}
      </div>
      <Card>
        <CardHeader title={category ? home.categories.find((c) => c.id === category)?.name ?? "Threads" : "All threads"}
          action={<div className="flex items-center gap-2"><Note m={msg} />
            {home.me.admin && <Link href={talkPath.settings()} className="text-[13px] text-[#0F6CBD] hover:underline">Settings</Link>}
            <Button size="sm" variant="ghost" onClick={async () => { const r = await markAllRead(); if (r.ok) { setMsg({ ok: true, text: "All marked as read." }); void load(0); } else setMsg({ ok: false, text: r.error }); }}>Mark all read</Button>
            {home.me.can_post && <Button size="sm" onClick={() => setComposing((x) => !x)}>{composing ? "Close" : "New thread"}</Button>}</div>} />
        <CardBody className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {[["latest", "Latest"], ["top", "Top"], ["unanswered", "Unanswered"]].map(([k, l]) => <button key={k} type="button" className={chip(sort === k)} onClick={() => setSort(k)}>{l}</button>)}
            <span className="mx-1 h-5 w-px bg-hair" />
            {[["unread", "Unread"], ["mine", "Mine"], ["following", "Following"], ...(home.me.moderator ? [["reported", "Reported"]] : [])].map(([k, l]) =>
              <button key={k} type="button" className={chip(filter === k)} onClick={() => setFilter((f) => (f === k ? null : k))}>{l}</button>)}
            {home.space.university && (
              <Select className="h-8 text-[12px]" aria-label="Campus" value={campus ?? ""} onChange={(e) => setCampus(e.target.value ? Number(e.target.value) : null)}>
                <option value="">All campuses</option>
                {myCampus && <option value={myCampus.id}>My campus ({myCampus.name})</option>}
                {home.campuses.filter((c) => !c.mine).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            )}
            <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); setQuery(q.trim()); }}>
              <Input className="h-8 w-56 text-[12px]" aria-label={`Search ${home.space.name}`} placeholder={`Search ${home.space.name}`} value={q} onChange={(e) => setQ(e.target.value)} />
              <Button size="sm" variant="subtle" type="submit">Search</Button>
            </form>
          </div>
          {home.tags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 text-[12px] text-ink-500">
              <span>Tags:</span>
              {home.tags.map((t) => <button key={t.id} type="button" className={`${tagChip(false)} ${tag === t.id ? "ring-1 ring-ink-900" : ""}`} onClick={() => setTag((x) => (x === t.id ? null : t.id))}>#{t.name}</button>)}
              {tagName && <button type="button" className="text-[#0F6CBD] hover:underline" onClick={() => setTag(null)}>clear</button>}
            </div>
          )}
          {composing && <Composer home={home} onDone={(id) => router.push(talkPath.thread(id))} />}
        </CardBody>
      </Card>
      {rows.length === 0 && !loading ? (
        <EmptyState art="nothing-yet" title={query ? "Nothing matches" : "No threads here yet"} hint={home.me.can_post ? "Start one: ask a question or share something with everyone." : undefined} />
      ) : (
        <Card><CardBody className="p-0">
          <ul>{rows.map((t) => <ThreadItem key={t.id} t={t} />)}</ul>
          {more && <div className="border-t border-hair px-4 py-2"><Button size="sm" variant="subtle" disabled={loading} onClick={() => load(rows.length)}>Show more</Button></div>}
        </CardBody></Card>
      )}
    </div>
  );
}

function ThreadItem({ t }: { t: ThreadRow }) {
  return (
    <li className="border-t border-hair px-4 py-2.5 first:border-t-0">
      <Link href={talkPath.thread(t.id)} className="block">
        <span className="flex flex-wrap items-center gap-2 text-[13px]">
          {t.pinned && <span className="text-[12px] font-medium text-ink-900">Pinned</span>}
          <span className="text-[12px] text-ink-500">{t.category}</span>
          {t.unread && <span className="h-2 w-2 shrink-0 rounded-full bg-[#0F6CBD]" aria-label="Unread" />}
          <span className={`text-[#0F6CBD] ${t.unread ? "font-bold" : "font-medium"} ${t.deleted ? "italic text-ink-500" : ""}`}>{t.title}</span>
          {t.edited && !t.deleted && <span className="text-[12px] text-ink-500">edited</span>}
          {t.accepted && <span className="text-[12px] font-medium text-up">Answered</span>}
          {t.locked && <span className="text-[12px] text-ink-500">Locked</span>}
          {t.hidden && <span className="text-[12px] text-down">Hidden</span>}
          {t.flags > 0 && <span className="text-[12px] font-medium text-down">Reported ({t.flags})</span>}
        </span>
        <span className="mt-0.5 block text-[12px] text-ink-500">{t.snippet}</span>
        <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-ink-500">
          <span>{t.author} · {t.author_role}{t.author_campus ? `, ${t.author_campus}` : ""}</span>
          <span>· {t.reply_count} repl{t.reply_count === 1 ? "y" : "ies"} · {t.upvotes} upvote{t.upvotes === 1 ? "" : "s"} · {when(t.last_activity_at)}</span>
          {t.tags.map((g) => <span key={g.id} className={tagChip(g.campus_id != null)}>{g.campus_id != null ? g.name : `#${g.name}`}</span>)}
        </span>
      </Link>
    </li>
  );
}

function Composer({ home, onDone }: { home: Home; onDone: (id: number) => void }) {
  const cats = home.categories.filter((c) => !c.staff_only || home.me.kind === "staff" || home.me.moderator);
  const [category, setCategory] = useState<number>(cats.find((c) => c.name === "General")?.id ?? cats[0]?.id ?? 0);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const picked = useRef<Picked>(new Map());
  const [tags, setTags] = useState("");
  const [campuses, setCampuses] = useState<number[]>(home.campuses.filter((c) => c.mine).map((c) => c.id));
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true); setMsg(null);
    const r = await postThread({ category, title, body: toTokens(body, picked.current), tags: tags.split(/[,\s]+/).filter(Boolean).slice(0, 5), campuses });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
    onDone(Number(r.data));
  };
  return (
    <div className="space-y-2 rounded-sm border border-hair p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select className="h-9 text-[13px]" aria-label="Category" value={category} onChange={(e) => setCategory(Number(e.target.value))}>
          {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <Input className="h-9 min-w-64 flex-1 text-[13px]" aria-label="Thread title" placeholder="A title that says what it is about" value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <MentionBox className="min-h-32 text-[13px]" label="Thread text" placeholder="Write your question or post. Type @ and a name to mention someone. Your name is shown with it." value={body} onChange={setBody} picked={picked} />
      <div className="flex flex-wrap items-center gap-3 text-[12px] text-ink-700">
        <label className="flex items-center gap-1">Tags<Input className="h-8 w-56 text-[12px]" aria-label="Tags" placeholder="for example fest, hostel (up to 5)" value={tags} onChange={(e) => setTags(e.target.value)} /></label>
        {home.space.university && (
          <span className="flex flex-wrap items-center gap-2" role="group" aria-label="Campus tags">
            <span>Campuses:</span>
            {home.campuses.map((c) => (
              <label key={c.id} className="flex items-center gap-1">
                <input type="checkbox" checked={campuses.includes(c.id)} onChange={(e) => setCampuses((x) => (e.target.checked ? [...x, c.id] : x.filter((y) => y !== c.id)))} />{c.name}
              </label>
            ))}
            <span className="text-ink-500">(none: every campus)</span>
          </span>
        )}
      </div>
      <div className="flex items-center gap-2"><Button size="sm" disabled={busy || title.trim().length < 3 || !body.trim()} onClick={send}>Post</Button><Note m={msg} /></div>
    </div>
  );
}
