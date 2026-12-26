"use client";
// A space (design view "space", Google-Spaces-style): header, tabs (Topics, Pinned, Files, Members, Rankings),
// conversation cards with two latest replies and an inline reply, the new-since divider, Jump to new, and the space composer.
import { useEffect, useState } from "react";
import { Ic, type IconName } from "@/components/talk/icons";
import { Av, Empty, Modal, MsgBox, ago, day, initials, inkOn, spaceColor, useLayer, useToast } from "@/components/talk/ui";
import { RankRow } from "@/components/talk/charts";
import { Chg } from "@/components/talk/ui";
import { Doubts } from "@/components/talk/screen-doubts";
import { Composer } from "@/components/talk/composer";
import { L, useTalk } from "@/components/talk/app";
import { openAsk } from "@/components/talk/ask";
import {
  rankings, replyX, spaceFiles, spaceFollow, spaceMembers, spacePinned, spaceTopics, spaceView, type Conv, type Rankings, type SpaceFile, type SpaceView,
} from "@/lib/talk-live";

const TABS = ["Topics", "Doubts", "Pinned", "Files", "Members", "Rankings"] as const;
type Tab = (typeof TABS)[number];
const kindLabel = (s: SpaceView) => s.kind === "course" ? ["Course", s.code, "forum"].filter(Boolean).join(" · ") : s.kind === "class" ? "Class · notices" : "Campus · forum";

export function SpaceScreen({ id }: { id: number }) {
  const ctx = useTalk();
  const toast = useToast();
  const [sp, setSp] = useState<SpaceView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(() => (typeof window !== "undefined" && window.location.hash === "#rankings" ? "Rankings" : typeof window !== "undefined" && window.location.hash === "#doubts" ? "Doubts" : "Topics"));
  useEffect(() => { spaceView(id).then((r) => (r.ok ? setSp(r.data) : setErr(r.error))); }, [id]);
  if (err) return <div className="in"><div className="pad"><MsgBox type="err" lead="Couldn’t open this space." detail={err} /></div></div>;
  if (!sp) return <div className="in spv"><div className="sp-head"><span className="sp-ico skel" /><div style={{ flex: 1 }}><div className="skel" style={{ height: 20, width: "40%" }} /></div></div></div>;
  const bg = spaceColor(sp.kind);
  const shown: Tab = tab === "Doubts" && !sp.doubts ? "Topics" : tab;
  const toggleFollow = async () => {
    const r = await spaceFollow(sp.id, !sp.following);
    if (!r.ok) { toast(r.error, { type: "err" }); return; }
    setSp({ ...sp, following: r.data.following });
    ctx.reloadSpaces();
  };
  const bell = async () => {
    const next = sp.notify === "all" ? "default" : "all";
    const r = await spaceFollow(sp.id, true, next);
    if (!r.ok) { toast(r.error, { type: "err" }); return; }
    setSp({ ...sp, following: true, notify: next });
    toast(next === "all" ? "You’ll be told about every new topic here." : "Back to your usual settings for this space.", { type: "info" });
  };
  return (
    <div className="in spv">
      <div className="sp-head">
        <span className="sp-ico" style={{ background: bg, color: inkOn(bg) }}>{initials(sp.name)}</span>
        <div style={{ minWidth: 0 }}>
          <h1>{sp.name}</h1>
          <div className="sp-sub">{kindLabel(sp)}{sp.term && sp.state !== "current" ? ` · ${sp.term}` : ""} · <span className="avs">{sp.people.map((n) => <Av key={n} n={n} s={20} />)}</span>{sp.members.toLocaleString("en-IN")} members</div>
        </div>
        <div className="sp-acts">
          <button className={`btn sm${sp.following ? " on-sel" : ""}`} aria-pressed={sp.following} onClick={toggleFollow}><Ic k={sp.following ? "check" : "plus"} s={16} />{sp.following ? "Following" : "Follow space"}</button>
          <button className="ib" aria-label="Notifications for this space" title={sp.notify === "all" ? "Notify me: all new topics" : "Notify me: my usual settings"} aria-pressed={sp.notify === "all"} onClick={bell}><Ic k="bell" /></button>
        </div>
      </div>
      <div className="tabs sp-tabs" role="tablist">
        {/* a course has Doubts beside its chat; the number is what waits for an answer, shown to those who answer */}
        {TABS.filter((t) => t !== "Doubts" || sp.doubts).map((t) => <button key={t} role="tab" className={shown === t ? "sel" : ""} aria-selected={shown === t} onClick={() => setTab(t)}>{t === "Topics" && sp.doubts ? "Chat" : t}{t === "Doubts" && !!sp.doubts?.waiting && <span className="dbt-count">{sp.doubts.waiting}</span>}</button>)}
      </div>
      {sp.state === "earlier" && <div className="banner" style={{ boxShadow: "inset 0 0 0 1px rgba(62,166,255,.22)" }}><span className="mi" style={{ color: "#3ea6ff", display: "inline-grid" }}><Ic k="info" s={18} /></span>
        <span><b style={{ color: "var(--ink)", fontWeight: 600 }}>Earlier this semester.</b> <span className="sub">You moved section on {day(sp.until!)}. You see everything up to then; you can’t post here.</span></span></div>}
      {shown === "Topics" ? <Topics sp={sp} /> : shown === "Doubts" ? <Doubts sp={sp} /> : shown === "Pinned" ? <Pinned sp={sp} /> : shown === "Files" ? <Files sp={sp} /> : shown === "Members" ? <Members sp={sp} />
        : <div style={{ padding: "16px var(--edge) 32px" }}><RankingsView room={sp.id} /></div>}
    </div>
  );
}

function Topics({ sp }: { sp: SpaceView }) {
  const ctx = useTalk();
  const layer = useLayer();
  const toast = useToast();
  const [convs, setConvs] = useState<Conv[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [jump, setJump] = useState(true);
  const load = () => spaceTopics(sp.id).then((r) => setConvs(r.ok ? r.data : []));
  useEffect(() => { load(); }, [sp.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!convs) return <div className="convs"><div className="conv"><div className="skel" style={{ height: 16, width: "50%" }} /><div className="skel" style={{ height: 12, width: "80%", marginTop: 12 }} /></div></div>;
  const firstNew = convs.findIndex((c) => c.new), nNew = convs.filter((c) => c.new).length;
  const canAsk = sp.can_ask;
  const composerText = sp.state === "earlier" ? "Read-only: you moved to another section" : !sp.can_post ? "This space is closed"
    : canAsk ? sp.doubts ? "Start a chat…" : `Ask in ${sp.name}…` : "Teachers post notices here; reply under one";
  return (
    <>
      <div className="convs">
        {convs.length === 0 && <Empty t="No topics here yet." btn={canAsk ? <button className="btn pri" onClick={() => openAsk(layer, ctx, sp.id)}>{sp.doubts ? "Start a chat" : "Ask a question"}</button> : undefined} />}
        {convs.map((c, i) => (
          <div key={c.id}>
            {i === firstNew && <div className="newdiv" id="newdiv">{nNew} new since you last looked</div>}
            <article className="conv" id={`c${c.id}`}>
              <div className="ctop"><Av n={c.author} s={24} /><b>{c.author}</b><span>{ago(c.at)}</span>{c.new && <span className="dot" aria-label="New" />}</div>
              <h3><L to={{ v: "topic", id: c.id }}>{c.title}</L>{c.solved && <span className="ok" title="Solved"><Ic k="solved" s={18} /></span>}</h3>
              {c.body && <div className="q">{c.body}</div>}
              {c.last.length > 0 && (
                <div className="reps">
                  {c.last.map((r) => (
                    <div className="rep" key={r.id}><Av n={r.author} s={24} /><span>{r.accepted && <span className="sol"><Ic k="solved" s={16} /></span>}<b>{r.author}</b>{r.body}</span></div>
                  ))}
                </div>
              )}
              <div className="foot">
                {c.replies > c.last.length ? <L to={{ v: "topic", id: c.id }} className="more">{c.replies - c.last.length} more repl{c.replies - c.last.length === 1 ? "y" : "ies"}</L>
                  : c.last.length ? null : <span className="more">No replies yet</span>}
                {sp.can_post && !c.locked && (open === c.id ? (
                  <div className="ibox">
                    <Composer compact autoFocus room={sp.id} minHeight={72} placeholder="Reply. Type @ to mention someone." onCancel={() => setOpen(null)}
                      send={async (body, embeds, atts) => { const r = await replyX(c.id, body, embeds, atts); if (!r.ok) return r; toast("Replied."); setOpen(null); load(); return { ok: true }; }} />
                  </div>
                ) : <button className="ireply" onClick={() => setOpen(c.id)}>Reply</button>)}
              </div>
            </article>
          </div>
        ))}
      </div>
      {nNew > 0 && jump && (
        <button className="jump" onClick={() => { document.getElementById("newdiv")?.scrollIntoView({ behavior: "smooth", block: "center" }); setJump(false); }}>
          <Ic k="down" s={16} />Jump to new · {nNew}
        </button>
      )}
      <div className="spcomp">
        <button disabled={!canAsk} onClick={() => canAsk && openAsk(layer, ctx, sp.id)} style={canAsk ? undefined : { cursor: "default" }}>
          <Ic k={canAsk ? "plus" : "lock"} s={18} />{composerText}{canAsk && <span className="send"><Ic k="send" s={18} /></span>}
        </button>
      </div>
    </>
  );
}

function Pinned({ sp }: { sp: SpaceView }) {
  const [rows, setRows] = useState<{ id: number; title: string; author: string; at: string }[] | null>(null);
  useEffect(() => { spacePinned(sp.id).then((r) => setRows(r.ok ? r.data : [])); }, [sp.id]);
  if (!rows) return null;
  if (!rows.length) return <Empty t="Nothing pinned yet." sub="Moderators pin rules and timetables here." />;
  return <div className="flist">{rows.map((p) => (
    <L key={p.id} to={{ v: "topic", id: p.id }} className="frow"><span className="fi"><Ic k="pin" s={18} /></span><span style={{ minWidth: 0 }}><b>{p.title}</b><span>{p.author}</span></span><span>{day(p.at)}</span></L>
  ))}</div>;
}

const FILTERS = ["All", "Docs", "PDFs", "Images", "Sheets", "Other"] as const;
const fileGroup = (f: SpaceFile) => f.kind === "pdf" || /pdf/.test(f.mime ?? f.name) ? "PDFs" : f.kind === "image" || f.kind === "photo" ? "Images"
  : f.kind === "sheet" || /sheet|xls|csv/i.test(f.mime ?? f.name) ? "Sheets" : ["doc", "slides", "office", "drive", "onedrive"].includes(f.kind) ? "Docs" : "Other";
const fileIcon = (f: SpaceFile): IconName => ({ PDFs: "pdf", Images: "image", Sheets: "sheet", Docs: f.kind === "slides" ? "slides" : "doc", Other: "file" } as Record<string, IconName>)[fileGroup(f)];
const fileKind = (f: SpaceFile) => f.kind === "drive" ? "Google Drive" : f.kind === "onedrive" ? "OneDrive" : f.kind === "doc" ? "Google Doc" : f.kind === "sheet" ? "Google Sheet"
  : f.kind === "slides" ? "Google Slides" : f.kind === "office" ? "Office file" : f.kind === "pdf" ? "PDF" : f.kind === "image" ? "Image" : "File";
function Files({ sp }: { sp: SpaceView }) {
  const [rows, setRows] = useState<SpaceFile[] | null>(null);
  const [f, setF] = useState<(typeof FILTERS)[number]>("All");
  useEffect(() => { spaceFiles(sp.id).then((r) => setRows(r.ok ? r.data : [])); }, [sp.id]);
  const show = (rows ?? []).filter((x) => f === "All" || fileGroup(x) === f);
  return (
    <div className="flist">
      <div className="chips" style={{ padding: "16px var(--edge) 8px" }}>{FILTERS.map((t) => <button key={t} className={`chip${f === t ? " sel" : ""}`} onClick={() => setF(t)}>{t}</button>)}</div>
      {rows && show.length === 0 ? <Empty t="No files of this type yet." /> : show.map((x, i) => (
        <a key={i} className="frow" href={x.url ?? `/t/${x.thread}`} target={x.url ? "_blank" : undefined} rel="noopener noreferrer">
          <span className="fi"><Ic k={fileIcon(x)} s={18} /></span>
          <span style={{ minWidth: 0 }}><b>{x.name}</b><span>{fileKind(x)} · {x.by}, in a topic</span></span>
          <span style={{ display: "flex", alignItems: "center", gap: 8 }}>{ago(x.at)}<span className="ib sm" aria-hidden="true"><Ic k="open" s={16} /></span></span>
        </a>
      ))}
    </div>
  );
}

function Members({ sp }: { sp: SpaceView }) {
  const [m, setM] = useState<{ staff: { name: string; detail: string }[]; students: { name: string; detail: string }[]; student_count: number } | null>(null);
  useEffect(() => { spaceMembers(sp.id).then((r) => r.ok && setM(r.data)); }, [sp.id]);
  if (!m) return null;
  const from = sp.kind === "course" ? "Members come from course registration; nobody adds them by hand." : sp.kind === "class" ? "Members come from the class list for this year; nobody adds them by hand."
    : "Everyone at the campus is a member.";
  return (
    <div className="flist">
      <div className="wsh"><h2>Staff</h2><span className="cnt">{m.staff.length}</span></div>
      {m.staff.map((p) => <div key={p.name} className="frow" style={{ width: "100%" }}><Av n={p.name} s={40} /><span style={{ minWidth: 0 }}><b>{p.name}</b><span>{p.detail}</span></span><span /></div>)}
      <div className="wsh"><h2>Students</h2><span className="cnt">{m.student_count}</span></div>
      {m.students.map((p, i) => <div key={p.name + i} className="frow" style={{ width: "100%" }}><Av n={p.name} s={40} /><span style={{ minWidth: 0 }}><b>{p.name}</b><span>{p.detail}</span></span><span /></div>)}
      {m.student_count > m.students.length && <p className="ter" style={{ padding: "12px var(--edge) 0", font: "var(--fs13)", margin: 0 }}>and {m.student_count - m.students.length} more</p>}
      <p className="ter" style={{ padding: "12px var(--edge)", font: "var(--fs13)" }}>{from}</p>
    </div>
  );
}

/* ---------- rankings (also used under Insights) ---------- */
const RANGES = [["week", "This week"], ["month", "This month"], ["semester", "This semester"]] as const;
export function RankingsView({ room }: { room: number | null }) {
  const { staff } = useTalk();
  const layer = useLayer();
  const [who, setWho] = useState<"students" | "staff">(staff ? "staff" : "students");
  const [range, setRange] = useState<"week" | "month" | "semester">("month");
  const key = `${room}-${who}-${range}`;
  const [res, setRes] = useState<{ key: string; data: Rankings } | null>(null);
  useEffect(() => { rankings(room, who, range).then((r) => setRes({ key: `${room}-${who}-${range}`, data: r.ok ? r.data : { rows: [], me: null, total: 0 } })); }, [room, who, range]);
  const data = res?.key === key ? res.data : null;
  const mx = data?.rows[0]?.points ?? 1;
  const mine = (who === "staff") === staff;
  const inTop = data?.rows.some((r) => r.me);
  const how = () => layer.open(
    <Modal title="How this is counted">
      <p className="sec" style={{ margin: "0 0 12px" }}>Points come from helping, not from posting a lot.</p>
      <table className="ktable"><tbody>
        <tr><td>Answer accepted as the solution</td><td><b>10</b></td></tr><tr><td>Answer that someone liked</td><td><b>3</b></td></tr>
        <tr><td>Question others found useful (liked or followed)</td><td><b>2</b></td></tr><tr><td>Reply</td><td><b>1</b>, up to 5 a day</td></tr>
        <tr><td>Removed or reported posts</td><td><b>0</b></td></tr>
      </tbody></table>
      <p className="sec" style={{ margin: "12px 0 0", font: "var(--fs13)" }}>Students and staff are ranked separately. You can hide your name in Settings; you still see your own rank.</p>
    </Modal>);
  return (
    <div className="rk-list">
      <div className="rk-bar">
        <div className="tkseg" role="group" aria-label="Who" style={{ gridTemplateColumns: "repeat(2,max-content)" }}>
          <i style={{ display: "none" }} />
          {(["students", "staff"] as const).map((w) => <button key={w} className={who === w ? "sel" : ""} style={who === w ? { background: "#f1f1f1", color: "#0f0f0f" } : undefined} onClick={() => setWho(w)}>{w === "students" ? "Students" : "Staff"}</button>)}
        </div>
        <div className="chips">{RANGES.map(([k, l]) => <button key={k} className={`chip${range === k ? " sel" : ""}`} onClick={() => setRange(k)}>{l}</button>)}</div>
        <button className="btn ghost sm" style={{ marginLeft: "auto" }} onClick={how}><Ic k="info" s={16} />How this is counted</button>
      </div>
      {data === null ? <div className="skel" style={{ height: 44 }} /> : data.rows.length === 0 ? <Empty t="No points yet in this period." sub="Answer a question to get on the board." /> : (
        <>
          {data.rows.map((r, i) => <RankRow key={i} rank={r.rank} name={r.name} detail={r.detail} points={r.points} move={r.move} mine={r.me} hidden={r.hidden} mx={mx} />)}
          {mine && !inTop && data.me && (
            <div className="rk-pin">
              <RankRow rank={data.me.rank} name={data.me.name} detail={data.me.detail} points={data.me.points} move={data.me.move} mine hidden={false} mx={mx} />
              <p className="ter" style={{ font: "var(--fs13)", margin: "8px 12px 0" }}>
                You · #{data.me.rank} · {data.me.points} points{data.me.move ? <> · <Chg t={(data.me.move > 0 ? "+" : "−") + Math.abs(data.me.move)} /> places</> : null}
                {data.me.to_next ? ` · ${data.me.to_next} points to reach #${data.me.next_rank}` : ""}
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
