"use client";
// Ask a question (design: openAsk). A space or a category, tags, Write / Preview, similar topics, Post.
import { useEffect, useRef, useState } from "react";
import { Ic } from "@/components/talk/icons";
import { Sq, catColor, spaceColor, useLayer, useToast } from "@/components/talk/ui";
import { Composer } from "@/components/talk/composer";
import { PostText } from "@/components/talk/embeds";
import type { Ctx } from "@/components/talk/app";
import { useTalk } from "@/components/talk/app";
import { ask, listTopics, type TopicRow } from "@/lib/talk-live";

type Target = { room: number | null; category: number | null; name: string; detail: string; color: string };
export function openAsk(layer: { open: (n: React.ReactNode, k?: "modal" | "panel") => void }, _ctx: Ctx, room: number | null = null) {
  layer.open(<AskModal presetRoom={room} />);
}

function AskModal({ presetRoom }: { presetRoom: number | null }) {
  const { home, spaces, go } = useTalk();
  const toast = useToast();
  const layer = useLayer();
  const targets: Target[] = [
    ...spaces.filter((s) => s.state === "current" && s.can_ask).map((s) => ({ room: s.id, category: null, name: s.name,
      detail: s.kind === "course" ? "Course · forum" : s.kind === "class" ? "Class · notices" : "Campus · forum", color: spaceColor(s.kind) })),
    ...home.categories.filter((c) => !c.staff_only || home.me.kind === "staff").map((c) => ({ room: null, category: c.id, name: c.name, detail: "Category", color: catColor(c.name, c.id) })),
  ];
  const first = targets.find((x) => x.room === presetRoom && presetRoom != null) ?? targets.find((x) => x.room == null) ?? targets[0];
  const [target, setTarget] = useState<Target | undefined>(first);
  const [pick, setPick] = useState(false);
  const [title, setTitle] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [tagIn, setTagIn] = useState("");
  const [tab, setTab] = useState(0);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [similar, setSimilar] = useState<TopicRow | null>(null);
  const action = useRef<(() => Promise<void>) | null>(null);
  const q = title.trim().length >= 6 ? title.trim() : "";
  useEffect(() => {
    if (!q) return;
    const t = setTimeout(() => listTopics({ category: null, tag: null, campus: null, sort: "latest", q, offset: 0, filter: null })
      .then((r) => setSimilar(r.ok ? r.data[0] ?? null : null)), 400);
    return () => clearTimeout(t);
  }, [q]);
  const addTag = (v: string) => {
    const n = v.trim().replace(/^#/, "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").slice(0, 40);
    if (n && !tags.includes(n) && tags.length < 5) setTags([...tags, n]);
    setTagIn("");
  };
  const close = layer.close;
  const post = async () => {
    if (title.trim().length < 6) { toast("Write a title of at least 6 letters.", { type: "warn" }); return; }
    if (!target) return;
    setBusy(true);
    await action.current?.();
    setBusy(false);
  };
  return (
    <div className="modal wide" role="dialog" aria-label="Ask a question">
      <div className="mh"><h2>Ask a question</h2><button className="ib" onClick={close} aria-label="Close"><Ic k="close" /></button></div>
      <div className="mb">
        <label className="lbl2" style={{ marginTop: 0 }}>Title <span style={{ color: "var(--danger)" }}>*</span></label>
        <input className="field" style={{ fontSize: 17, fontWeight: 600, minHeight: 48 }} placeholder="Title: what is it about?" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
        <label className="lbl2">Space <span style={{ color: "var(--danger)" }}>*</span></label>
        <button className="field" style={{ display: "flex", alignItems: "center", gap: 10, textAlign: "left" }} onClick={() => setPick(!pick)} aria-expanded={pick}>
          {target && <><Sq c={target.color} s={12} />{target.name}<span className="ter" style={{ marginLeft: 4 }}>· {target.detail}</span></>}
          <span style={{ marginLeft: "auto" }}><Ic k="down" s={18} /></span>
        </button>
        {pick && (
          <div className="space-pick" style={{ marginTop: 6, padding: 6, borderRadius: 6, background: "var(--raise3)", maxHeight: 260, overflowY: "auto" }}>
            {targets.map((x) => (
              <button key={`${x.room}-${x.category}`} className="opt" style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 44, padding: "0 10px", width: "100%" }}
                onClick={() => { setTarget(x); setPick(false); }}>
                <Sq c={x.color} s={12} />{x.name}<small style={{ marginLeft: "auto", color: "var(--ter)" }}>{x.detail}</small>
              </button>
            ))}
          </div>
        )}
        <label className="lbl2">Tags</label>
        <div className="tagin">
          {tags.map((g) => <span className="tk" key={g}>#{g}<button className="ib" style={{ width: 20, height: 20 }} aria-label={`Remove ${g}`} onClick={() => setTags(tags.filter((x) => x !== g))}><Ic k="close" s={12} /></button></span>)}
          <input placeholder="Add a tag" value={tagIn} onChange={(e) => setTagIn(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === "," || e.key === " ") { e.preventDefault(); addTag(tagIn); } if (e.key === "Backspace" && !tagIn) setTags(tags.slice(0, -1)); }} onBlur={() => tagIn && addTag(tagIn)} />
        </div>
        <div className="tabs" style={{ marginTop: 14 }} role="tablist">
          <button className={tab === 0 ? "sel" : ""} onClick={() => setTab(0)}>Write</button>
          <button className={tab === 1 ? "sel" : ""} onClick={() => setTab(1)}>Preview</button>
        </div>
        <label className="lbl2">Details <span style={{ color: "var(--danger)" }}>*</span></label>
        <div className={tab === 1 ? "hide" : ""}>
          <Composer room={target?.room ?? null} placeholder="Say what you need. Type @ to mention someone, # for a tag." minHeight={140} hideSend actionRef={action} onText={setBody}
            style={{ margin: "10px 0 0" }}
            send={async (b, embeds, atts) => {
              const t = target!;
              const r = await ask({ room: t.room, category: t.category, title: title.trim(), body: b, tags, campuses: [], embeds, atts });
              if (!r.ok) return r;
              toast("Posted.");
              layer.close();
              go({ v: "topic", id: r.data });
              return { ok: true };
            }} />
        </div>
        {tab === 1 && <div className="txt" style={{ padding: "14px 4px", minHeight: 160 }}>{body.trim() ? <PostText text={body} className="" /> : <span className="ter">Nothing to preview yet.</span>}</div>}
        {q && similar && (
          <p className="ter" style={{ fontSize: 13, margin: "10px 0 0" }}>Similar: <a href={`/t/${similar.id}`} onClick={(e) => { e.preventDefault(); layer.close(); go({ v: "topic", id: similar.id }); }}
            style={{ color: "var(--sec)", textDecoration: "underline" }}>{similar.title}</a>{similar.accepted ? " (solved)" : ""}</p>
        )}
      </div>
      <div className="mf">
        <span className="ter" style={{ fontSize: 13 }}>Your name shows with the post.</span>
        <button className="btn ghost" style={{ marginLeft: "auto" }} onClick={close}>Cancel</button>
        <button className="btn pri" disabled={busy} onClick={post}>{busy ? <><span className="spin" />Posting</> : <><Ic k="send" s={16} />Post</>}</button>
      </div>
    </div>
  );
}
