"use client";
// TALK on its own site (talk<label>.campustwin.org). One client app: the server only sends this shell (no data), every
// screen reads the database straight from the browser with the person's own sign-in, and moving between screens uses
// history.pushState (Next 16 keeps it in its router), so a click inside TALK never costs a Worker request.
import "@/components/talk/talk.css";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Ic } from "@/components/talk/icons";
import { Av, LayerHost, Sq, ToastHost, ago, catColor, day, spaceColor, useLayer } from "@/components/talk/ui";
import { setTalkSite, talkHome, mySpaces, unreadCount, waiting, myNotes, markAllRead, type Home, type MySpace, type Note } from "@/lib/talk-live";
import { TopicsScreen, PeopleScreen, SearchScreen } from "@/components/talk/screen-topics";
import { TopicScreen } from "@/components/talk/screen-topic";
import { SpaceScreen } from "@/components/talk/screen-space";
import { InboxScreen, MentionsScreen } from "@/components/talk/screen-work";
import { InsightsScreen, MyInsightsScreen, MeScreen } from "@/components/talk/screen-insights";
import { SettingsScreen } from "@/components/talk/screen-settings";
import { openAsk } from "@/components/talk/ask";
import { TipHost } from "@/components/talk/charts";

/* ---------- where you are ---------- */
export type View = "list" | "topic" | "space" | "activity" | "bookmarks" | "people" | "search" | "me" | "myinsights" | "settings" | "inbox" | "mentions" | "insights";
export type Route = { v: View; id?: number; q?: string; cat?: number; tag?: number };
export const WORK: View[] = ["inbox", "mentions", "insights"];
export function parseRoute(path: string, search: string): Route {
  const sp = new URLSearchParams(search);
  const num = (s: string | null) => (s && /^\d{1,12}$/.test(s) ? Number(s) : undefined);
  const m = path.match(/^\/(t|s)\/(\d{1,12})\/?$/);
  if (m) return { v: m[1] === "t" ? "topic" : "space", id: Number(m[2]) };
  switch (path.replace(/\/$/, "") || "/") {
    case "/activity": return { v: "activity" };
    case "/bookmarks": return { v: "bookmarks" };
    case "/people": return { v: "people" };
    case "/find": return { v: "search", q: sp.get("q") ?? "" };   // not /search: next.config sends /search to the ERP
    case "/me": return { v: "me" };
    case "/insights": return { v: "myinsights" };
    case "/settings": return { v: "settings" };
    case "/w": return { v: "inbox" };
    case "/w/mentions": return { v: "mentions" };
    case "/w/insights": return { v: "insights" };
    default: return { v: "list", cat: num(sp.get("c")), tag: num(sp.get("g")) };
  }
}
export function hrefOf(r: Route): string {
  switch (r.v) {
    case "topic": return `/t/${r.id}`;
    case "space": return `/s/${r.id}`;
    case "activity": return "/activity";
    case "bookmarks": return "/bookmarks";
    case "people": return "/people";
    case "search": return `/find${r.q ? "?q=" + encodeURIComponent(r.q) : ""}`;
    case "me": return "/me";
    case "myinsights": return "/insights";
    case "settings": return "/settings";
    case "inbox": return "/w";
    case "mentions": return "/w/mentions";
    case "insights": return "/w/insights";
    default: return r.cat ? `/?c=${r.cat}` : r.tag ? `/?g=${r.tag}` : "/";
  }
}

/* ---------- what every screen can reach ---------- */
export type Ctx = {
  route: Route; go: (r: Route | string) => void; home: Home; spaces: MySpace[]; reloadSpaces: () => void; staff: boolean; person: string;
  erp: string | null; campusName: string; waitingN: number | null; setWaitingN: (n: number | null) => void;
};
const TalkCtx = createContext<Ctx | null>(null);
export const useTalk = () => useContext(TalkCtx)!;
/** an in-app link: a real <a> (opens in a new tab with a modifier), moved by pushState otherwise */
export function L({ to, className, children, style, onClick, title, ...rest }: { to: Route | string; className?: string; children: React.ReactNode; style?: React.CSSProperties;
  onClick?: () => void; title?: string; "aria-label"?: string; "aria-current"?: "page" | undefined }) {
  const { go } = useTalk();
  const href = typeof to === "string" ? to : hrefOf(to);
  return (
    <a href={href} className={className} style={style} title={title} {...rest}
      onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); onClick?.(); go(to); }}>{children}</a>
  );
}

export function TalkApp({ school, person, erp, campusName }: { school: string; person: string; erp: string | null; campusName: string }) {
  setTalkSite(school);
  const [route, setRoute] = useState<Route>(() => (typeof window === "undefined" ? { v: "list" } : parseRoute(window.location.pathname, window.location.search)));
  const [home, setHome] = useState<Home | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [spaces, setSpaces] = useState<MySpace[]>([]);
  const [waitingN, setWaitingN] = useState<number | null>(null);

  useEffect(() => {
    const pop = () => setRoute(parseRoute(window.location.pathname, window.location.search));
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);
  const go = useCallback((r: Route | string) => {
    const href = typeof r === "string" ? r : hrefOf(r);
    const u = new URL(href, window.location.href);
    window.history.pushState(null, "", u.pathname + u.search + u.hash);
    setRoute(parseRoute(u.pathname, u.search));
    window.scrollTo(0, 0);
  }, []);
  const reloadSpaces = useCallback(() => { mySpaces().then((r) => r.ok && setSpaces(r.data)); }, []);
  useEffect(() => {
    talkHome().then((r) => (r.ok ? setHome(r.data) : setErr(r.error)));
    reloadSpaces();
  }, [reloadSpaces]);
  const staff = home?.me.kind === "staff";
  useEffect(() => {
    if (!staff) return;
    waiting().then((r) => {
      if (!r.ok) return;
      const w = r.data;
      setWaitingN(w.student_leave.length + w.staff_step.length + w.staff_final.length + w.desk.length + w.doubts.length);
    });
  }, [staff]);
  // students never get the staff workspace
  const v = !staff && home && WORK.includes(route.v) ? "list" : route.v;

  if (err) return <div className="tk"><div className="app"><div className="pad"><p className="sec">{err}</p></div></div></div>;
  if (!home) return <div className="tk"><div className="app"><header className="top"><span className="logo"><span className="mark">T</span></span></header></div></div>;
  const ctx: Ctx = { route: { ...route, v }, go, home, spaces, reloadSpaces, staff, person, erp, campusName, waitingN, setWaitingN };
  return (
    <div className="tk">
      <TalkCtx.Provider value={ctx}>
        <ToastHost>
          <LayerHost>
            <div className="app" id="app">
              <Header />
              <div className="body">
                <Sidebar />
                <main className="main" id="main"><Screen /></main>
              </div>
            </div>
            <TipHost />
          </LayerHost>
        </ToastHost>
      </TalkCtx.Provider>
    </div>
  );
}

function Screen() {
  const { route } = useTalk();
  switch (route.v) {
    case "topic": return <TopicScreen key={route.id} id={route.id!} />;
    case "space": return <SpaceScreen key={route.id} id={route.id!} />;
    case "activity": return <TopicsScreen key="activity" mode="activity" />;
    case "bookmarks": return <TopicsScreen key="bookmarks" mode="bookmarks" />;
    case "people": return <PeopleScreen />;
    case "search": return <SearchScreen key={route.q} q={route.q ?? ""} />;
    case "me": return <MeScreen />;
    case "myinsights": return <MyInsightsScreen />;
    case "settings": return <SettingsScreen />;
    case "inbox": return <InboxScreen />;
    case "mentions": return <MentionsScreen />;
    case "insights": return <InsightsScreen />;
    default: return <TopicsScreen key={`list-${route.cat}-${route.tag}`} mode="list" />;
  }
}

/* ---------- header ---------- */
function Header() {
  const ctx = useTalk();
  const { home, route, go, person } = ctx;
  const layer = useLayer();
  const [unread, setUnread] = useState(0);
  const [q, setQ] = useState(route.v === "search" ? route.q ?? "" : "");
  useEffect(() => { unreadCount().then((r) => r.ok && setUnread(r.data)); }, [route.v, route.id]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const a = document.activeElement?.tagName;
      if (e.key === "/" && a !== "INPUT" && a !== "TEXTAREA") { e.preventDefault(); (document.querySelector(".tk .search input") as HTMLInputElement | null)?.focus(); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const work = WORK.includes(route.v);
  return (
    <header className="top">
      <L to="/" className="logo"><span className="mark">T</span><span className="wide-only">{home.space.name.toUpperCase()}</span></L>
      <label className="search wide-only">
        <Ic k="search" s={18} />
        <input placeholder="Search TALK" aria-label="Search TALK" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && q.trim()) go({ v: "search", q: q.trim() }); }} />
        <kbd>/</kbd>
      </label>
      <div className="tools" style={{ marginLeft: "auto" }}>
        {!work && route.v !== "space" && home.me.can_post && (
          <button className="btn pri ask" onClick={() => openAsk(layer, ctx)}><Ic k="plus" s={18} /><span>Ask</span></button>
        )}
        <button className="ib" aria-label={unread ? `Notifications, ${unread} new` : "Notifications"} onClick={(e) => { e.stopPropagation(); layer.open(<NotesPanel ctx={ctx} />, "panel"); }}>
          <Ic k="bell" />{unread > 0 && <span className="badge">{unread > 99 ? "99+" : unread}</span>}
        </button>
        <button className="ib" aria-label="You" onClick={(e) => { e.stopPropagation(); layer.open(<MeMenu ctx={ctx} />, "panel"); }}><Av n={person} s={30} /></button>
      </div>
    </header>
  );
}

const noteLink = (link: string | null) => {
  const m = link?.match(/\/dashboard\/talk\/(\d+)/);
  return m ? `/t/${m[1]}` : null;
};
function NotesPanel({ ctx }: { ctx: Ctx }) {
  const { close } = useLayer();
  const [notes, setNotes] = useState<Note[] | null>(null);
  useEffect(() => { myNotes().then((r) => setNotes(r.ok ? r.data.filter((n) => (n.event_key ?? "").startsWith("talk_")).slice(0, 8) : [])); }, []);
  return (
    <div className="panel" role="dialog" aria-label="Notifications">
      <div className="ph2"><h3>Notifications</h3>
        <button className="btn ghost sm" onClick={() => { markAllRead(); close(); }}>Mark all read</button>
        <button className="ib sm" aria-label="Settings" onClick={() => { close(); ctx.go({ v: "settings" }); }}><Ic k="gear" s={18} /></button>
      </div>
      {notes === null && <div style={{ padding: "8px 16px 16px" }}><div className="skel" style={{ height: 14, width: "70%" }} /></div>}
      {notes?.length === 0 && <p className="ter" style={{ padding: "8px 16px 16px", margin: 0, fontSize: 13 }}>Nothing new.</p>}
      {notes?.map((n) => {
        const to = noteLink(n.link);
        return (
          <a key={n.id} className="note" href={to ?? "#"} onClick={(e) => { e.preventDefault(); close(); if (to) ctx.go(to); }}>
            <Av n={n.title.replace(/ (mentioned|replied|posted).*/, "")} s={36} />
            <div><p>{n.body}</p><small>{ago(n.created_at)}</small></div>
            {n.read_at ? <span /> : <span className="dot" style={{ marginTop: 8 }} />}
          </a>
        );
      })}
      {ctx.staff && <div style={{ padding: "8px 16px 14px" }}><button className="btn ghost sm" style={{ width: "100%" }} onClick={() => { close(); ctx.go({ v: "mentions" }); }}>See all</button></div>}
    </div>
  );
}
function MeMenu({ ctx }: { ctx: Ctx }) {
  const { close } = useLayer();
  const nav = (r: Route) => { close(); ctx.go(r); };
  return (
    <div className="panel menu pop" style={{ position: "fixed", top: 52, right: 12, width: 280 }} role="menu">
      <div style={{ display: "flex", gap: 12, alignItems: "center", padding: 10 }}>
        <Av n={ctx.person} s={40} />
        <div><b>{ctx.person}</b><div className="ter" style={{ fontSize: 13 }}>{ctx.staff ? "Staff" : "Student"} · {ctx.campusName}</div></div>
      </div>
      <hr />
      <button className="opt" onClick={() => nav({ v: "me" })}><Ic k="user" s={18} />Your profile and stats</button>
      <button className="opt" onClick={() => nav({ v: "bookmarks" })}><Ic k="bookmark" s={18} />Bookmarks</button>
      <button className="opt" onClick={() => nav({ v: "settings" })}><Ic k="gear" s={18} />Settings</button>
      {ctx.erp && <a className="opt" href={ctx.erp}><Ic k="back" s={18} />Back to {ctx.campusName}</a>}
      <hr />
      <a className="opt" href="/auth/signout"><Ic k="signout" s={18} />Sign out</a>
    </div>
  );
}

/* ---------- workspace switch: a fixed "Workspace" label over a Campus | Staff slider; tap a side or drag the thumb ---------- */
function WorkspaceSwitch({ work, go }: { work: boolean; go: (to: string) => void }) {
  const [drag, setDrag] = useState<number | null>(null); // thumb position 0..1 while dragging
  const [start, setStart] = useState<{ x: number; w: number; moved: boolean } | null>(null);
  const to = (staff: boolean) => { if (staff !== work) go(staff ? "/w" : "/"); };
  const pos = drag ?? (work ? 1 : 0);
  return (
    <div className="wsw">
      <div className="wsw-lbl"><span>Workspace</span><span className="wsw-who">{work ? "Staff only" : "Students and staff"}</span></div>
      <div
        className={"wsw-track" + (drag !== null ? " dragging" : "")}
        role="radiogroup" aria-label="Workspace"
        style={{ ["--p" as string]: pos }}
        onKeyDown={(e) => { if (e.key.startsWith("Arrow")) { e.preventDefault(); to(e.key === "ArrowRight" || e.key === "ArrowDown" ? true : e.key === "ArrowLeft" || e.key === "ArrowUp" ? false : !work); } }}
        onPointerDown={(e) => { const r = e.currentTarget.getBoundingClientRect(); setStart({ x: e.clientX - r.left, w: r.width, moved: false }); e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => {
          if (!start) return;
          const r = e.currentTarget.getBoundingClientRect(); const x = e.clientX - r.left;
          if (!start.moved && Math.abs(x - start.x) < 4) return;
          if (!start.moved) setStart({ ...start, moved: true });
          setDrag(Math.min(1, Math.max(0, (x - r.width / 4) / (r.width / 2))));
        }}
        onPointerUp={(e) => {
          if (!start) return;
          const r = e.currentTarget.getBoundingClientRect(); const x = e.clientX - r.left;
          const staff = start.moved ? (drag ?? 0) > 0.5 : x > r.width / 2;
          setStart(null); setDrag(null); to(staff);
        }}
        onPointerCancel={() => { setStart(null); setDrag(null); }}
      >
        <span className="wsw-thumb" aria-hidden="true" />
        <button className="wsw-opt" role="radio" aria-checked={!work} tabIndex={work ? -1 : 0} onClick={(e) => { if (e.detail === 0) to(false); }}><Ic k="people" s={16} />Campus</button>
        <button className="wsw-opt" role="radio" aria-checked={work} tabIndex={work ? 0 : -1} onClick={(e) => { if (e.detail === 0) to(true); }}><Ic k="shield" s={16} />Staff</button>
      </div>
    </div>
  );
}

/* ---------- sidebar ---------- */
function NavItem({ to, icon, label, cur = false, n, unread = false, square }: { to: Route | string; icon?: Parameters<typeof Ic>[0]["k"]; label: string; cur?: boolean;
  n?: number | string | null; unread?: boolean; square?: string }) {
  return (
    <L to={to} className={`nav${cur ? " cur" : ""}${unread ? " unread" : ""}`} aria-current={cur ? "page" : undefined}>
      {square ? <span style={{ width: 20, display: "grid", placeItems: "center" }}><Sq c={square} /></span> : icon ? <Ic k={icon} /> : null}
      <span className="lbl">{label}</span>
      {unread && <span className="dot" aria-label="Unread" />}
      {n != null && n !== "" && <span className="n">{n}</span>}
    </L>
  );
}
function Sidebar() {
  const { route, home, spaces, staff, go, waitingN, erp, campusName } = useTalk();
  const v = route.v;
  const work = WORK.includes(v);
  const current = spaces.filter((s) => s.state === "current");
  const earlier = spaces.filter((s) => s.state === "earlier");
  const past = spaces.filter((s) => s.state === "past");
  const pastGroups = useMemo(() => {
    const g = new Map<string, MySpace[]>();
    for (const s of past) { const k = s.kind === "course" ? s.term ?? s.year ?? "" : s.year ?? ""; g.set(k, [...(g.get(k) ?? []), s]); }
    return [...g.entries()];
  }, [past]);
  return (
    <aside className="side" id="side">
      {staff && (
        <div style={{ padding: "12px 12px 6px" }}>
          <WorkspaceSwitch work={work} go={go} />
        </div>
      )}
      <div className="side-scroll">
        {work ? (
          <div className="in" key="work">
            <NavItem to="/w" icon="inbox" label="Waiting on you" cur={v === "inbox"} n={waitingN} />
            <NavItem to="/w/mentions" icon="at" label="Mentions" cur={v === "mentions"} />
            <NavItem to="/w/insights" icon="grid" label="Insights" cur={v === "insights"} />
            <div className="grp">Channels<span className="soon">Coming next</span></div>
            <div className="grp">Direct messages<span className="soon">Coming next</span></div>
          </div>
        ) : (
          <div className="in" key="community">
            <NavItem to="/" icon="topics" label="All topics" cur={v === "list" && !route.cat && !route.tag} />
            <NavItem to="/activity" icon="user" label="My activity" cur={v === "activity"} />
            <NavItem to="/bookmarks" icon="bookmark" label="Bookmarks" cur={v === "bookmarks"} />
            {!staff && <NavItem to="/insights" icon="grid" label="Insights" cur={v === "myinsights"} />}
            {spaces.length > 0 && <div className="grp">My spaces</div>}
            {current.map((s) => <NavItem key={s.id} to={`/s/${s.id}`} label={s.name} square={spaceColor(s.kind)} unread={s.unread} cur={v === "space" && route.id === s.id} />)}
            {earlier.length > 0 && (
              <>
                <div className="yr" style={{ padding: "8px 12px 4px 44px", font: "var(--fs12)", color: "var(--ter)" }}>Earlier this semester</div>
                {earlier.map((s) => <NavItem key={s.id} to={`/s/${s.id}`} label={`${s.name} · until ${day(s.until!)}`}
                  square={spaceColor(s.kind)} cur={v === "space" && route.id === s.id} />)}
              </>
            )}
            {past.length > 0 && (
              <details className="past">
                <summary><Ic k="down" s={16} />Past</summary>
                {pastGroups.map(([k, list]) => (
                  <div key={k}>
                    <div className="yr">{k}</div>
                    {list.map((s) => <NavItem key={s.id} to={`/s/${s.id}`} label={s.name} square={spaceColor(s.kind)} cur={v === "space" && route.id === s.id} />)}
                  </div>
                ))}
              </details>
            )}
            {home.categories.length > 0 && <div className="grp">Categories</div>}
            {home.categories.map((c) => <NavItem key={c.id} to={{ v: "list", cat: c.id }} label={c.name} square={catColor(c.name, c.id)} n={c.threads} cur={v === "list" && route.cat === c.id} />)}
            {home.tags.filter((t) => t.n > 0).length > 0 && <div className="grp">Tags</div>}
            {home.tags.filter((t) => t.n > 0).slice(0, 5).map((t) => <NavItem key={t.id} to={{ v: "list", tag: t.id }} icon="tag" label={t.name} cur={v === "list" && route.tag === t.id} />)}
            <div style={{ borderTop: "1px solid var(--line)", marginTop: 12, paddingTop: 12 }}><NavItem to="/people" icon="people" label="People" cur={v === "people"} /></div>
          </div>
        )}
      </div>
      <div className="side-foot">
        <NavItem to="/settings" icon="sliders" label="Settings" cur={v === "settings"} />
        {erp && <a className="nav" href={erp}><Ic k="back" /><span className="lbl">Back to {campusName}</span></a>}
      </div>
    </aside>
  );
}
