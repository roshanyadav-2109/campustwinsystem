"use client";
// All topics (the Discourse table), My activity, Bookmarks, People and Search: design views list, activity, bookmarks,
// people and search in talk.html.
import { useEffect, useMemo, useState } from "react";
import { Ic } from "@/components/talk/icons";
import { Av, Empty, SkelRows, Sq, ago, catColor, fmtN, useLayer, useToast } from "@/components/talk/ui";
import { L, useTalk } from "@/components/talk/app";
import { openAsk } from "@/components/talk/ask";
import { directory, listTopics, markAllRead, type DirRow, type TopicRow } from "@/lib/talk-live";

const CHIPS = ["Latest", "Unanswered", "Solved", "Top", "Following"] as const;
type Chip = (typeof CHIPS)[number];
const argsFor = (c: Chip) => ({ sort: c === "Top" ? "top" : c === "Unanswered" ? "unanswered" : "latest", filter: c === "Solved" ? "solved" : c === "Following" ? "following" : null });

export function TopicRowView({ x }: { x: TopicRow }) {
  const hot = x.reply_count >= 20;
  const people = x.posters ?? [x.author];
  return (
    <L to={{ v: "topic", id: x.id }} className={`trow${x.unread ? " new" : ""}`}>
      <div style={{ paddingRight: 16 }}>
        <div className="ttl">
          {x.pinned && <Ic k="pin" s={16} />}
          <span className="t">
            {x.title}
            {x.accepted && <span className="solvedi" title="Solved"><Ic k="solved" s={16} /></span>}
            {x.unread && <> <span className="dot" style={{ marginLeft: 6, verticalAlign: 2 }} aria-label="Unread" /></>}
          </span>
        </div>
        <div className="meta">
          <span className="cat"><Sq c={catColor(x.category, x.category_id)} />{x.category}</span>
          {x.tags.filter((g) => g.campus_id == null).map((g) => <span key={g.id} className="tg">#{g.name}</span>)}
          {x.author_campus && <span className="tg">{x.author_campus}</span>}
        </div>
        {x.pinned && x.snippet && <div className="excerpt">{x.snippet}</div>}
      </div>
      <div className="avs wide-cell">{people.slice(0, 5).map((n, i) => <Av key={n + i} n={n} s={26} />)}</div>
      <div className={`num wide-cell${hot ? " hot" : ""}`}>
        {hot && <><span style={{ display: "inline-flex", gap: 4, alignItems: "center", color: "var(--sec)" }}><Ic k="flame" s={14} /></span> </>}{x.reply_count}
      </div>
      <div className="num v wide-cell">{fmtN(x.views)}</div>
      <div className="act"><span className={`phone-cell num${hot ? " hot" : ""}`}>{x.reply_count || ""}</span>{ago(x.last_activity_at)}</div>
    </L>
  );
}
export const THead = () => <div className="thead wide-cell"><span>Topic</span><span /><span>Replies</span><span>Views</span><span>Activity</span></div>;

export function TopicsScreen({ mode }: { mode: "list" | "activity" | "bookmarks" | "mentions" }) {
  const ctx = useTalk();
  const { route, home } = ctx;
  const toast = useToast();
  const layer = useLayer();
  const [chip, setChip] = useState<Chip>("Latest");
  const [tab, setTab] = useState("All");
  const [campus, setCampus] = useState<number | null>(null);
  const key = `${chip}-${campus}-${tab}`;
  const [res, setRes] = useState<{ key: string; rows: TopicRow[] } | null>(null);
  const rows = res?.key === key ? res.rows : null;
  const setRows = (f: (old: TopicRow[] | null) => TopicRow[]) => setRes((r) => ({ key, rows: f(r?.key === key ? r.rows : null) }));
  const [more, setMore] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = (offset = 0) => {
    const a = mode === "list" ? argsFor(chip) : { sort: "latest", filter: mode === "activity" ? (tab === "Topics" ? "mine" : "activity") : mode };
    listTopics({ category: mode === "list" ? route.cat ?? null : null, tag: mode === "list" ? route.tag ?? null : null, campus, q: "", offset, ...a }).then((r) => {
      if (!r.ok) { setErr(r.error); return; }
      setErr(null);
      setRows((old) => (offset ? [...(old ?? []), ...r.data] : r.data));
      setMore(r.data.length === 25);
    });
  };
  useEffect(() => { load(0); }, [chip, campus, tab]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => {
    if (!rows || mode !== "activity") return rows;
    if (tab === "Replies") return rows.filter((x) => !x.mine);
    if (tab === "Solved") return rows.filter((x) => x.accepted);
    if (tab === "Likes") return rows.filter((x) => x.voted);
    return rows;
  }, [rows, tab, mode]);
  const cat = home.categories.find((c) => c.id === route.cat);
  const tag = home.tags.find((t) => t.id === route.tag);
  const list = err ? <div className="pad"><p className="sec" role="alert">{err}</p></div>
    : shown === null ? <SkelRows />
    : shown.length === 0 ? (
      mode === "list" ? (chip === "Following" ? <Empty t="Nothing you follow yet." sub="Follow a topic with the bell on its page." />
        : <Empty t="No topics here yet." btn={home.me.can_post ? <button className="btn pri" onClick={() => openAsk(layer, ctx)}>Ask a question</button> : undefined} />)
      : mode === "bookmarks" ? <Empty t="No bookmarks yet." sub="Save a topic with the bookmark on its page." />
      : mode === "mentions" ? <Empty t="No mentions yet." />
      : <Empty t="Nothing here yet." />)
    : <>{shown.map((x) => <TopicRowView key={x.id} x={x} />)}{more && <div className="pad" style={{ paddingTop: 16 }}><button className="btn sm" onClick={() => load(rows!.length)}>Show more</button></div>}</>;

  if (mode === "activity") return (
    <div className="in">
      <div className="pad" style={{ paddingBottom: 4 }}><h1 className="page">My activity</h1></div>
      <div className="tabs" style={{ padding: "0 20px" }}>{["All", "Topics", "Replies", "Solved", "Likes"].map((t) => <button key={t} className={tab === t ? "sel" : ""} onClick={() => setTab(t)}>{t}</button>)}</div>
      {list}
    </div>
  );
  if (mode === "bookmarks") return (
    <div className="in">
      <div className="pad" style={{ paddingBottom: 4 }}><h1 className="page">Bookmarks</h1></div>
      <THead />{list}
    </div>
  );
  return (
    <div className="in">
      {(cat || tag) && (
        <div className="pad" style={{ paddingBottom: 0, display: "flex", alignItems: "center", gap: 8 }}>
          {cat && <Sq c={catColor(cat.name, cat.id)} s={12} />}<h1 className="page">{cat ? cat.name : `#${tag!.name}`}</h1>
        </div>
      )}
      <div className="bar">
        <div className="chips" role="group" aria-label="Show">
          {CHIPS.map((k) => <button key={k} className={`chip${chip === k ? " sel" : ""}`} onClick={() => setChip(k)}>{k}</button>)}
        </div>
        {home.space.university && home.campuses.length > 1 && (
          <select className="field wide-cell" style={{ width: "auto", height: 32, minHeight: 32, paddingTop: 0, paddingBottom: 0, fontSize: 13 }} aria-label="Campus"
            value={campus ?? ""} onChange={(e) => setCampus(e.target.value ? Number(e.target.value) : null)}>
            <option value="">All campuses</option>
            {home.campuses.map((c) => <option key={c.id} value={c.id}>{c.mine ? "My campus" : c.name.replace(/ Campus$/, "")}</option>)}
          </select>
        )}
        <button className="ib sm" title="Mark all read" aria-label="Mark all read"
          onClick={() => markAllRead().then((r) => { if (r.ok) { toast("All marked read."); load(0); } })}><Ic k="check" s={18} /></button>
      </div>
      <THead />
      {list}
    </div>
  );
}

/* ---------- People ---------- */
export function PeopleScreen() {
  const [rows, setRows] = useState<DirRow[] | null>(null);
  const [chip, setChip] = useState("Most helpful");
  useEffect(() => { directory().then((r) => setRows(r.ok ? r.data : [])); }, []);
  const shown = (rows ?? []).filter((r) => chip === "Most helpful" || (chip === "Staff") === (r.role === "Staff"));
  const cols = { gridTemplateColumns: "minmax(0,1fr) 80px 80px 90px" };
  return (
    <div className="in">
      <div className="pad" style={{ paddingBottom: 4, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <h1 className="page">People</h1>
        <div className="chips" style={{ flex: "0 1 auto" }}>{["Most helpful", "Staff", "Students"].map((c) => <button key={c} className={`chip${chip === c ? " sel" : ""}`} onClick={() => setChip(c)}>{c}</button>)}</div>
      </div>
      <div className="thead wide-cell" style={cols}><span>Name</span><span style={{ textAlign: "right" }}>Topics</span><span style={{ textAlign: "right" }}>Replies</span><span style={{ textAlign: "right" }}>Solutions</span></div>
      {rows === null ? <SkelRows n={4} /> : shown.length === 0 ? <Empty t="Nobody has posted yet." /> : shown.map((r, i) => (
        <div className="trow" style={cols} key={r.name + i}>
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <Av n={r.name} s={36} />
            <div><div style={{ fontWeight: 500, fontSize: 15 }}>{r.name}</div><div className="ter" style={{ fontSize: 13 }}>{[r.role, r.campus].filter(Boolean).join(" · ")}</div></div>
          </div>
          <div className="num wide-cell">{r.topics}</div><div className="num wide-cell">{r.replies}</div><div className="num wide-cell ok">{r.solutions}</div>
          <div className="phone-cell ter" style={{ fontWeight: 400, fontSize: 13 }}>{r.solutions} solved</div>
        </div>
      ))}
    </div>
  );
}

/* ---------- Search ---------- */
const markUp = (text: string, q: string) => {
  const words = q.split(/\s+/).filter((w) => w.length > 1).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!words.length) return [text];
  return text.split(new RegExp(`(${words.join("|")})`, "ig")).map((part, i) =>
    i % 2 ? <mark key={i} style={{ background: "rgba(255,255,255,.16)", color: "var(--ink)", borderRadius: 3, padding: "0 2px" }}>{part}</mark> : part);
};
export function SearchScreen({ q: q0 }: { q: string }) {
  const { go, home } = useTalk();
  const [q, setQ] = useState(q0);
  const [kind, setKind] = useState("Topics");
  const [solved, setSolved] = useState(false);
  const [cat, setCat] = useState<number | null>(null);
  const skey = `${q0}-${cat}-${solved}`;
  const [res, setRes] = useState<{ key: string; rows: TopicRow[] } | null>(null);
  const rows = !q0 ? [] : res?.key === skey ? res.rows : null;
  const [people, setPeople] = useState<DirRow[]>([]);
  useEffect(() => {
    if (!q0) return;
    listTopics({ category: cat, tag: null, campus: null, sort: "latest", q: q0, offset: 0, filter: solved ? "solved" : null }).then((r) => setRes({ key: `${q0}-${cat}-${solved}`, rows: r.ok ? r.data : [] }));
    directory().then((r) => setPeople(r.ok ? r.data.filter((p) => p.name.toLowerCase().includes(q0.toLowerCase())) : []));
  }, [q0, cat, solved]);
  const catName = home.categories.find((c) => c.id === cat);
  const n = kind === "People" ? people.length : rows?.length ?? 0;
  return (
    <div className="in">
      <div className="pad" style={{ paddingBottom: 8 }}>
        <label className="search" style={{ maxWidth: "none", margin: 0 }}>
          <Ic k="search" s={18} />
          <input value={q} aria-label="Search" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") go({ v: "search", q: q.trim() }); }} />
          {q && <button className="ib sm" aria-label="Clear" onClick={() => { setQ(""); go({ v: "search", q: "" }); }}><Ic k="close" s={16} /></button>}
        </label>
      </div>
      <div className="bar" style={{ paddingTop: 4, flexWrap: "wrap" }}>
        <div className="chips">
          {["Topics", "Posts", "People"].map((k) => <button key={k} className={`chip${kind === k ? " sel" : ""}`} onClick={() => setKind(k)}>{k}</button>)}
          <span style={{ width: 1, background: "var(--line)", margin: "4px 4px" }} />
          <button className="chip" onClick={() => { const ids = [null, ...home.categories.map((c) => c.id)]; setCat(ids[(ids.indexOf(cat) + 1) % ids.length]); }}>
            {catName ? <><Sq c={catColor(catName.name, catName.id)} />{catName.name}</> : "Any category"}<Ic k="down" s={16} />
          </button>
          <button className={`chip${solved ? " sel" : ""}`} onClick={() => setSolved(!solved)}>Solved only</button>
        </div>
      </div>
      {q0 && <div className="pad" style={{ paddingTop: 8, paddingBottom: 6, fontSize: 13 }}><span className="ter">{n} result{n === 1 ? "" : "s"} for “{q0}”</span></div>}
      {!q0 ? <Empty t="Search topics, posts and people." />
        : kind === "People" ? people.map((p, i) => (
          <div className="trow" style={{ gridTemplateColumns: "1fr" }} key={p.name + i}>
            <div style={{ display: "flex", gap: 12, alignItems: "center" }}><Av n={p.name} s={36} /><div><div style={{ fontWeight: 500, fontSize: 15 }}>{markUp(p.name, q0)}</div><div className="ter" style={{ fontSize: 13 }}>{p.role}</div></div></div>
          </div>))
        : rows === null ? <SkelRows n={3} />
        : rows.map((x) => (
          <L key={x.id} to={{ v: "topic", id: x.id }} className="trow" style={{ gridTemplateColumns: "1fr" }}>
            <div>
              <div className="ttl"><span className="t">{markUp(x.title, q0)}{x.accepted && <span className="solvedi"><Ic k="solved" s={16} /></span>}</span></div>
              <div className="excerpt" style={{ maxWidth: "80ch" }}>{markUp(x.snippet, q0)}</div>
              <div className="meta"><span className="cat"><Sq c={catColor(x.category, x.category_id)} />{x.category}</span>
                {x.tags.filter((g) => g.campus_id == null).map((g) => <span key={g.id} className="tg">#{g.name}</span>)}<span>{x.author}</span></div>
            </div>
          </L>))}
    </div>
  );
}
