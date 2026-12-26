"use client";
// TALK home (approved patterns, 24 Dec 2026): filters, then the threads as one table; a new thread is written in the side panel.
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { istShort } from "@/lib/ist";
import { Btn, Filter, FilterBar, Fld, Input, Note, PageHead, Select } from "@/ui/parts";
import { Checkbox, StateButton } from "@/ui/kit";
import { None, PanelButton, Records } from "@/components/student/record-list";
import { talkHome, listThreads, postThread, markAllRead, talkPath, type Home, type ThreadRow } from "@/lib/talk-live";
import { MentionBox, toTokens, type Picked } from "@/components/talk/mention-box";

export type Msg = { ok: boolean; text: string } | null;
export const when = istShort;

/** Post text as written: paragraphs kept, https links made clickable, @mentions shown as names; never rendered as HTML. */
export function Body({ text, people = {} }: { text: string; people?: Record<string, string> }) {
  const parts = text.split(/(https:\/\/[^\s<>"']+|@\[(?:sf|st):\d{1,12}\])/g);
  return (
    <p className="whitespace-pre-wrap break-words text-[14px] leading-6 text-ink-900">
      {parts.map((p, i) => {
        if (i % 2 === 0) return <span key={i}>{p}</span>;
        if (p.startsWith("@[")) return <b key={i} className="font-semibold">@{people[p.slice(2, -1)] ?? "someone"}</b>;
        return <a key={i} href={p} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-[3px]">{p}</a>;
      })}
    </p>
  );
}

export function TalkHome() {
  const [home, setHome] = useState<Home | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    talkHome().then((r) => { if (!live) return; if (r.ok) setHome(r.data); else setErr(r.error); });
    return () => { live = false; };
  }, []);
  if (err) return <div><PageHead title="TALK" /><Note ok={false}>{err}</Note></div>;
  if (!home) return <div><PageHead title="TALK" /><p role="status">Opening</p></div>;
  if (!home.me.allowed) return <div><PageHead title={home.space.name} /><None>{home.me.reason || "Not open to you"}</None></div>;
  return <Board home={home} />;
}

const SORTS = [{ value: "latest", label: "Latest" }, { value: "top", label: "Top" }, { value: "unanswered", label: "Unanswered" }];
const num = (v: string) => (v ? Number(v) : null);

function Board({ home }: { home: Home }) {
  const [category, setCategory] = useState<number | null>(null);
  const [campus, setCampus] = useState<number | null>(null);
  const [tag, setTag] = useState<number | null>(null);
  const [sort, setSort] = useState("latest");
  const [filter, setFilter] = useState<string | null>(null);
  const [q, setQ] = useState(""); // what is typed; query is what was searched
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<ThreadRow[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<Msg>(null);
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
  const mine = home.campuses.find((c) => c.mine);
  const changed = category !== null || campus !== null || tag !== null || filter !== null || !!query || sort !== "latest";
  const clear = () => { setCategory(null); setCampus(null); setTag(null); setFilter(null); setQ(""); setQuery(""); setSort("latest"); };
  const readAll = async () => {
    const r = await markAllRead();
    if (r.ok) { setMsg({ ok: true, text: "All marked as read." }); void load(0); } else setMsg({ ok: false, text: r.error });
  };
  const university = home.space.university;
  return (
    <div>
      <PageHead title={home.space.name}>
        {home.me.admin && <Btn icon="gear" href={talkPath.settings()}>Settings</Btn>}
        {home.me.can_post && <PanelButton label="New thread" icon="plus"><Composer home={home} /></PanelButton>}
      </PageHead>
      <FilterBar clear={changed ? clear : null} right={<Btn onClick={readAll}>Mark all read</Btn>}>
        <form className="flex gap-2 max-sm:w-full" role="search" onSubmit={(e) => { e.preventDefault(); setQuery(q.trim()); }}>
          <Input type="search" className="h-9 sm:w-56!" aria-label={`Search ${home.space.name}`} placeholder="Search threads" value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value) setQuery(""); }} />
          <Btn type="submit">Search</Btn>
        </form>
        <Filter label="Category" value={String(category ?? "")} changed={category !== null} onChange={(v) => setCategory(num(v))}
          options={[{ value: "", label: "All" }, ...home.categories.map((c) => ({ value: String(c.id), label: c.threads ? `${c.name} (${c.threads})` : c.name }))]} />
        <Filter label="Show" value={filter ?? ""} changed={filter !== null} onChange={(v) => setFilter(v || null)}
          options={[{ value: "", label: "All" }, { value: "unread", label: "Unread" }, { value: "mine", label: "Mine" }, { value: "following", label: "Following" }, ...(home.me.moderator ? [{ value: "reported", label: "Reported" }] : [])]} />
        <Filter label="Sort" value={sort} changed={sort !== "latest"} onChange={setSort} options={SORTS} />
        {university && <Filter label="Campus" value={String(campus ?? "")} changed={campus !== null} onChange={(v) => setCampus(num(v))}
          options={[{ value: "", label: "All" }, ...(mine ? [{ value: String(mine.id), label: `My campus (${mine.name})` }] : []), ...home.campuses.filter((c) => !c.mine).map((c) => ({ value: String(c.id), label: c.name }))]} />}
        {home.tags.length > 0 && <Filter label="Tag" value={String(tag ?? "")} changed={tag !== null} onChange={(v) => setTag(num(v))}
          options={[{ value: "", label: "Any" }, ...home.tags.map((t) => ({ value: String(t.id), label: `#${t.name}` }))]} />}
      </FilterBar>
      {msg && <div className="mb-4"><Note ok={msg.ok}>{msg.text}</Note></div>}
      {rows.length === 0 && loading ? <p role="status">Opening</p> : (
        <Records art="no-results" label="Threads" size={100000} none={changed ? "Nothing matches" : home.me.can_post ? "No threads yet. Ask a question or share something with everyone." : "No threads yet"}
          columns={[{ label: "Thread", width: "40%" }, { label: "Category" }, { label: "Started by", width: "18%" }, { label: "Replies", align: "right" }, { label: "Upvotes", align: "right", wide: true }, { label: "Last post" }]}
          rows={rows.map((t) => ({
            id: t.id, name: t.title, href: talkPath.thread(t.id),
            cells: [<Subject key="t" t={t} />, t.category, <span key="a">{t.author}<span className="block text-[13px]">{t.author_role}{t.author_campus ? `, ${t.author_campus}` : ""}</span></span>, t.reply_count, t.upvotes, when(t.last_activity_at)],
          }))} />
      )}
      {more && <div className="mt-4"><Btn size={28} disabled={loading} onClick={() => load(rows.length)}>Show more</Btn></div>}
    </div>
  );
}

/** The thread's title with its state in words, the first lines and its tags. */
function Subject({ t }: { t: ThreadRow }) {
  const state = [t.unread && "Unread", t.pinned && "Pinned", t.accepted && "Answered", t.locked && "Locked", t.hidden && "Hidden", t.edited && !t.deleted && "Edited"].filter(Boolean).join(", ");
  const tags = t.tags.map((g) => (g.campus_id != null ? g.name : `#${g.name}`)).join(", ");
  return (
    <span className="block space-y-0.5 py-1.5 text-[13px] font-normal">
      <span className={`block text-[14px] ${t.unread ? "font-bold" : "font-medium"}`}>{t.title}</span>
      {t.snippet && <span className="line-clamp-1">{t.snippet}</span>}
      {t.flags > 0 && <span className="block text-[var(--k-alert)]">Reported ({t.flags})</span>}
      {state && <span className="block">{state}</span>}
      {tags && <span className="block">{tags}</span>}
    </span>
  );
}

function Composer({ home }: { home: Home }) {
  const router = useRouter();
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
    router.push(talkPath.thread(Number(r.data)));
  };
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (!busy) void send(); }}>
      {home.space.description && <p>{home.space.description}</p>}
      <Fld label="Category" htmlFor="talk-c"><Select id="talk-c" value={category} onChange={(e) => setCategory(Number(e.target.value))}>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Fld>
      <Fld label="Title" htmlFor="talk-t"><Input required id="talk-t" value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} /></Fld>
      <Fld label="Your post" htmlFor="talk-b" hint="Type @ and a name to mention someone. Your name is shown with it."><MentionBox id="talk-b" required className="min-h-40" label="Your post" value={body} onChange={setBody} picked={picked} /></Fld>
      <Fld label="Tags" htmlFor="talk-g" hint="Up to 5, for example fest, hostel"><Input id="talk-g" value={tags} onChange={(e) => setTags(e.target.value)} /></Fld>
      {home.space.university && (
        <fieldset>
          <legend className="ct-label mb-1.5">Campuses</legend>
          <div className="space-y-2">
            {home.campuses.map((c) => <Checkbox key={c.id} label={c.name} checked={campuses.includes(c.id)} onChange={(e) => setCampuses((x) => (e.target.checked ? [...x, c.id] : x.filter((y) => y !== c.id)))} />)}
          </div>
          <span className="kc-hint">Choose none to reach every campus.</span>
        </fieldset>
      )}
      <StateButton type="submit" state={busy ? "working" : "ready"} ready="Post" working="Posting" done="Posted" disabled={title.trim().length < 3 || !body.trim()} />
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
    </form>
  );
}
