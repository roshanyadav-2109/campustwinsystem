"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { btnGhost, btnPrimary, inputCls } from "@/components/ui";
import { useLive } from "@/lib/live";
import {
  blockUser, chatFileLink, conversationMembers, createGroup, decideCard, deleteMessage, deskInbox, deskSet, editMessage, findPeople, hrTeam, openConversation, openDesk,
  prepareChatFile, reportMessage, sendMessage, startDirect, updateGroup, type DeskRow,
} from "./actions";

type Card = { kind: string; ref: number; status: string; title: string; detail: string; open: boolean; can_act: boolean; link: string };
type Msg = {
  id: number; rev: number; at: string; sender: string | null; name: string; mine: boolean; kind: string; deleted: boolean; edited: boolean; body: string | null;
  reply: { id: number; name: string; body: string | null } | null; att: { name: string; type: string; size: number } | null; mention_names: string[]; mentioned_me: boolean;
  link: string | null; card: Card | null; can_edit: boolean;
};
type Item = { id: number; kind: string; title: string; status: string; at: string | null; preview: string | null; unread: number };
type Inbox = { me: string; is_hr: boolean; unread: number; desk: number; items: Item[] };
type Conv = {
  id: number; kind: string; title: string; status: string; is_hr: boolean; assigned_to: string | null; assigned_name: string | null; subject_name: string | null; mine_desk: boolean;
  other: string | null; blocked_by_me: boolean; can_post: boolean; why_not: string | null; can_manage: boolean; members: number; last_read: number; files: boolean;
  messages: Msg[]; more: boolean; rev: number; reads: number[]; me: string;
};
type Person = { user: string; name: string; code: string; department: string | null };

const KIND_LABEL: Record<string, string> = { direct: "Chat", group: "Group", team: "Team", announce: "Announcements", desk: "Ask HR", system: "Notices" };
const STATUS_LABEL: Record<string, string> = { approved: "Approved", rejected: "Declined", cancelled: "Cancelled", paid: "Paid", pending: "Waiting", submitted: "Waiting", review: "Waiting for the second approval" };
const clock = (t: string) => new Date(t).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
const dayOf = (t: string) => new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const short = (t: string | null) => {
  if (!t) return "";
  const d = new Date(t), now = new Date();
  return d.toDateString() === now.toDateString() ? clock(t) : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
};
const visible = () => typeof document === "undefined" || document.visibilityState === "visible";

function merge(old: Msg[], fresh: Msg[]): Msg[] {
  const m = new Map(old.map((x) => [x.id, x]));
  for (const f of fresh) { const o = m.get(f.id); if (!o || f.rev >= o.rev) m.set(f.id, f); }
  return [...m.values()].sort((a, b) => a.id - b.id);
}

export function ChatApp({ initial, openId }: { initial: Inbox; openId: number | null }) {
  const [inbox, setInbox] = useState<Inbox>(initial);
  const [active, setActive] = useState<number | null>(openId);
  const [conv, setConv] = useState<Conv | null>(null);
  const [q, setQ] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [panel, setPanel] = useState<null | "new" | "group" | "desk" | "members">(null);
  const [mobileConv, setMobileConv] = useState(openId !== null);
  const rev = useRef(0);
  const convRef = useRef<Conv | null>(null);
  useEffect(() => { convRef.current = conv; }, [conv]);

  const refreshInbox = useCallback(async () => {
    try { const r = await fetch("/api/chat?op=inbox", { cache: "no-store" }); if (r.ok) setInbox(await r.json()); } catch { /* try again next time */ }
  }, []);

  // fetch a conversation and show it; the caller has already chosen it on screen
  const load = useCallback(async (id: number) => {
    const r = await openConversation(id, null);
    if ("error" in r && r.error) { setErr(r.error); setConv(null); return; }
    const c = (r as { data: Conv }).data;
    rev.current = c.rev; setConv(c);
    window.history.replaceState(null, "", `/chat?c=${id}`);
    refreshInbox();
  }, [refreshInbox]);

  const open = useCallback(async (id: number) => {
    setActive(id); setMobileConv(true); setPanel(null); setErr(null);
    await load(id);
  }, [load]);

  useEffect(() => { if (openId) void load(openId); }, [openId, load]);

  // what is new in the open conversation (messages after the last seen revision, open cards, read receipts)
  const pollOpen = useCallback(async () => {
    const c = convRef.current;
    if (!c || !visible()) return;
    const cards = c.messages.filter((m) => m.card?.open).map((m) => m.id).slice(-20).join(",");
    try {
      const r = await fetch(`/api/chat?op=poll&c=${c.id}&after=${rev.current}&cards=${cards}`, { cache: "no-store" });
      if (!r.ok) return;
      const d = await r.json();
      rev.current = Math.max(rev.current, d.rev ?? 0);
      setConv((cur) => {
        if (!cur || cur.id !== c.id) return cur;
        let msgs = merge(cur.messages, d.messages ?? []);
        const cs = d.cards ?? {};
        msgs = msgs.map((m) => (cs[String(m.id)] ? { ...m, card: cs[String(m.id)] } : m));
        return { ...cur, messages: msgs, status: d.status ?? cur.status, reads: d.reads ?? cur.reads };
      });
    } catch { /* try again */ }
  }, []);

  // At once by live signal ("chat:<id>": a message, an edit, a member, the status or a read receipt of one of this person's
  // conversations): the list, and the open conversation when it is the one. The list is still asked every 20 s (new Desk
  // conversations reach HR people who are not yet among their members, so no signal reaches them); the open conversation every
  // 30 s while live works (an HR person reading a Desk conversation they are not a member of), else every 10 s as before.
  const liveOn = useLive(["chat:*"], (topic) => {
    if (!visible()) return;
    void refreshInbox();
    if (convRef.current && topic === `chat:${convRef.current.id}`) void pollOpen();
  });
  useEffect(() => {
    const t = setInterval(pollOpen, liveOn ? 30000 : 10000);
    const t2 = setInterval(() => { if (visible()) refreshInbox(); }, 20000);
    return () => { clearInterval(t); clearInterval(t2); };
  }, [refreshInbox, pollOpen, liveOn]);

  const items = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? inbox.items.filter((i) => i.title.toLowerCase().includes(s) || (i.preview ?? "").toLowerCase().includes(s)) : inbox.items;
  }, [inbox, q]);

  const afterSend = (id: number) => { setPanel(null); open(id); };

  return (
    <div className="grid h-[calc(100dvh-9.5rem)] min-h-[420px] overflow-hidden rounded-md border border-cx-line bg-cx-card lg:grid-cols-[320px_minmax(0,1fr)]">
      <aside className={`${mobileConv ? "hidden lg:flex" : "flex"} min-h-0 flex-col border-r border-cx-line`}>
        <div className="space-y-2 border-b border-cx-line p-3">
          <div className="flex gap-2">
            <button className={btnPrimary} onClick={() => setPanel("new")}>New chat</button>
            <button className={btnGhost} onClick={async () => { const r = await openDesk(); if (r.error !== undefined) setErr(r.error); else afterSend(r.id); }}>Ask HR</button>
            {inbox.is_hr && <button className={btnGhost} onClick={() => setPanel("desk")}>HR desk{inbox.desk > 0 ? ` (${inbox.desk})` : ""}</button>}
          </div>
          <label htmlFor="chat-search" className="sr-only">Search conversations</label>
          <input id="chat-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search conversations" className={inputCls} />
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {items.map((i) => (
            <li key={i.id}>
              <button onClick={() => open(i.id)} className={`flex w-full items-start gap-2 border-b border-cx-line px-3 py-2.5 text-left hover:bg-cx-raised ${active === i.id ? "bg-cx-sel" : ""}`}>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className={`truncate text-[13.5px] ${i.unread ? "font-semibold text-cx-text" : "text-cx-text"}`}>{i.title}</span>
                    <span className="shrink-0 text-[11.5px] text-cx-faint">{short(i.at)}</span>
                  </span>
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-[12.5px] text-cx-muted">{i.preview ?? KIND_LABEL[i.kind]}</span>
                    {i.unread > 0 && <span className="shrink-0 rounded-full bg-cx-text px-1.5 text-[11px] font-semibold text-white">{i.unread >= 100 ? "99+" : i.unread}</span>}
                  </span>
                </span>
              </button>
            </li>
          ))}
          {!items.length && <li className="px-3 py-6 text-[13px] text-cx-muted">{q ? "No conversation matches." : "No conversations yet. Choose New chat."}</li>}
        </ul>
      </aside>

      <section className={`${mobileConv ? "flex" : "hidden lg:flex"} min-h-0 min-w-0 flex-col`}>
        {panel === "new" && <NewChat onPick={async (u) => { const r = await startDirect(u); if (r.error !== undefined) setErr(r.error); else afterSend(r.id); }} onGroup={inbox.is_hr ? () => setPanel("group") : undefined} onClose={() => setPanel(null)} err={err} />}
        {panel === "group" && <NewGroup onDone={afterSend} onClose={() => setPanel(null)} />}
        {panel === "desk" && <DeskList onOpen={(id) => open(id)} onClose={() => setPanel(null)} />}
        {!panel && conv && <Conversation key={conv.id} conv={conv} setConv={setConv} rev={rev} onBack={() => setMobileConv(false)} onChanged={refreshInbox} onReload={() => open(conv.id)} />}
        {!panel && !conv && (
          <div className="flex flex-1 items-center justify-center p-6 text-center text-[13.5px] text-cx-muted">
            {err ?? "Choose a conversation, or start a new chat."}
          </div>
        )}
      </section>
    </div>
  );
}

function PanelHead({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="flex items-center justify-between border-b border-cx-line px-4 py-3">
      <h2 className="text-[14px] font-semibold text-cx-text">{title}</h2>
      <button className={btnGhost} onClick={onClose}>Close</button>
    </div>
  );
}

function usePeople() {
  const [q, setQ] = useState("");
  const [list, setList] = useState<Person[]>([]);
  useEffect(() => {
    let live = true;
    const t = setTimeout(async () => { const r = await findPeople(q); if (live) setList(r); }, 200);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  return { q, setQ, list };
}

function NewChat({ onPick, onGroup, onClose, err }: { onPick: (u: string) => void; onGroup?: () => void; onClose: () => void; err: string | null }) {
  const p = usePeople();
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PanelHead title="New chat" onClose={onClose} />
      <div className="space-y-2 p-4">
        <label htmlFor="people-q" className="sr-only">Find a person</label>
        <input id="people-q" autoFocus value={p.q} onChange={(e) => p.setQ(e.target.value)} placeholder="Find a person by name or number" className={inputCls} />
        {onGroup && <button className={btnGhost} onClick={onGroup}>Make a group</button>}
        {err && <p role="alert" className="text-[13px] text-cx-bad">{err}</p>}
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {p.list.map((x) => (
          <li key={x.user}><button onClick={() => onPick(x.user)} className="flex w-full flex-col border-b border-cx-line px-4 py-2 text-left hover:bg-cx-raised">
            <span className="text-[13.5px] text-cx-text">{x.name}</span><span className="text-[12px] text-cx-muted">{x.code}{x.department ? `, ${x.department}` : ""}</span>
          </button></li>
        ))}
        {!p.list.length && <li className="px-4 py-3 text-[13px] text-cx-muted">No one found.</li>}
      </ul>
    </div>
  );
}

function NewGroup({ onDone, onClose }: { onDone: (id: number) => void; onClose: () => void }) {
  const p = usePeople();
  const [title, setTitle] = useState("");
  const [chosen, setChosen] = useState<Person[]>([]);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PanelHead title="New group" onClose={onClose} />
      <div className="space-y-2 p-4">
        <label htmlFor="g-title" className="sr-only">Group name</label>
        <input id="g-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="Group name" className={inputCls} />
        <p className="text-[12.5px] text-cx-muted">{chosen.length ? chosen.map((c) => c.name).join(", ") : "No one added yet."}</p>
        <input value={p.q} onChange={(e) => p.setQ(e.target.value)} placeholder="Find people to add" aria-label="Find people to add" className={inputCls} />
        <button className={btnPrimary} onClick={async () => { const r = await createGroup(title, chosen.map((c) => c.user)); if (r.error !== undefined) setErr(r.error); else onDone(r.id); }}>Make the group</button>
        {err && <p role="alert" className="text-[13px] text-cx-bad">{err}</p>}
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {p.list.map((x) => {
          const on = chosen.some((c) => c.user === x.user);
          return <li key={x.user}><button onClick={() => setChosen(on ? chosen.filter((c) => c.user !== x.user) : [...chosen, x])} className="flex w-full justify-between border-b border-cx-line px-4 py-2 text-left text-[13.5px] hover:bg-cx-raised">
            <span>{x.name} <span className="text-cx-muted">{x.code}</span></span><span className="text-cx-muted">{on ? "Added" : "Add"}</span></button></li>;
        })}
      </ul>
    </div>
  );
}

function DeskList({ onOpen, onClose }: { onOpen: (id: number) => void; onClose: () => void }) {
  const [status, setStatus] = useState("open");
  const [rows, setRows] = useState<DeskRow[] | null>(null);
  useEffect(() => { let live = true; deskInbox(status).then((r) => { if (live) setRows(r); }); return () => { live = false; }; }, [status]);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PanelHead title="HR desk: questions from employees" onClose={onClose} />
      <div className="flex gap-2 p-3">
        {["open", "closed", "all"].map((s) => <button key={s} onClick={() => setStatus(s)} className={status === s ? btnPrimary : btnGhost}>{s === "open" ? "Open" : s === "closed" ? "Closed" : "All"}</button>)}
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {(rows ?? []).map((r) => (
          <li key={r.id}><button onClick={() => onOpen(r.id)} className="flex w-full flex-col border-b border-cx-line px-4 py-2.5 text-left hover:bg-cx-raised">
            <span className="flex justify-between gap-2 text-[13.5px] text-cx-text"><span className={r.waiting ? "font-semibold" : ""}>{r.name}</span><span className="text-[12px] text-cx-faint">{short(r.at)}</span></span>
            <span className="truncate text-[12.5px] text-cx-muted">{r.preview}</span>
            <span className="text-[12px] text-cx-muted">{r.status === "closed" ? "Closed" : r.waiting ? "Waiting for HR" : "Answered"}{r.assigned_name ? `, with ${r.assigned_name}` : ", not assigned"}</span>
          </button></li>
        ))}
        {rows && !rows.length && <li className="px-4 py-4 text-[13px] text-cx-muted">Nothing here.</li>}
      </ul>
    </div>
  );
}

function renderBody(m: Msg) {
  const text = m.body ?? "";
  if (!m.mention_names.length) return text;
  const esc = m.mention_names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const parts = text.split(new RegExp(`(@(?:${esc.join("|")}))`, "g"));
  return parts.map((p, i) => (i % 2 ? <span key={i} className="rounded bg-cx-sel px-0.5 font-medium text-cx-text">{p}</span> : p));
}

function Conversation({ conv, setConv, rev, onBack, onChanged, onReload }: {
  conv: Conv; setConv: React.Dispatch<React.SetStateAction<Conv | null>>; rev: React.MutableRefObject<number>; onBack: () => void; onChanged: () => void; onReload: () => void;
}) {
  const [text, setText] = useState("");
  const [reply, setReply] = useState<Msg | null>(null);
  const [editing, setEditing] = useState<Msg | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [mentions, setMentions] = useState<{ user: string; name: string }[]>([]);
  const [members, setMembers] = useState<{ user: string; name: string; role: string }[]>([]);
  const [showInfo, setShowInfo] = useState(false);
  const [team, setTeam] = useState<{ user: string; name: string }[]>([]);
  const endRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const listRef = useRef<HTMLDivElement>(null);
  const canMention = ["direct", "group", "team"].includes(conv.kind);

  useEffect(() => { if (canMention) conversationMembers(conv.id).then(setMembers); if (conv.is_hr && conv.kind === "desk") hrTeam().then(setTeam); }, [conv.id, conv.kind, canMention, conv.is_hr]);
  useEffect(() => { if (stick.current) endRef.current?.scrollIntoView({ block: "end" }); }, [conv.messages.length]);

  const mentionQuery = /(?:^|\s)@([^\s@]{0,30})$/.exec(text);
  const suggestions = mentionQuery && canMention ? members.filter((m) => m.user !== conv.me && m.name.toLowerCase().includes(mentionQuery[1].toLowerCase())).slice(0, 5) : [];

  async function send() {
    if (busy) return;
    const body = text.trim();
    if (editing) {
      setBusy(true); const r = await editMessage(editing.id, body); setBusy(false);
      if (r.error) return setErr(r.error);
      setEditing(null); setText(""); return poll();
    }
    if (!body && !file) return;
    setBusy(true); setErr(null);
    let att = null;
    if (file) {
      const p = await prepareChatFile(conv.id, file.type, file.size);
      if (p.error !== undefined) { setBusy(false); return setErr(p.error); }
      try {
        const put = await fetch(p.url, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
        if (!put.ok) throw new Error("upload");
      } catch { setBusy(false); return setErr("The file could not be uploaded. Try again."); }
      att = { key: p.key, name: file.name.slice(0, 200), type: file.type, size: file.size };
    }
    const ids = mentions.filter((m) => body.includes("@" + m.name)).map((m) => m.user);
    const r = await sendMessage(conv.id, body, reply?.id ?? null, ids, att);
    setBusy(false);
    if (r.error) return setErr(r.error);
    setText(""); setReply(null); setFile(null); setMentions([]); stick.current = true;
    poll(); onChanged();
  }

  async function poll() {
    const r = await fetch(`/api/chat?op=poll&c=${conv.id}&after=${rev.current}`, { cache: "no-store" });
    if (!r.ok) return;
    const d = await r.json();
    rev.current = Math.max(rev.current, d.rev ?? 0);
    setConv((cur) => (cur && cur.id === conv.id ? { ...cur, messages: merge(cur.messages, d.messages ?? []), status: d.status ?? cur.status, reads: d.reads ?? cur.reads } : cur));
  }

  async function older() {
    const first = conv.messages[0]?.id;
    if (!first) return;
    const r = await openConversation(conv.id, first);
    if ("data" in r && r.data) { const d = r.data as Conv; setConv((cur) => (cur ? { ...cur, messages: merge(cur.messages, d.messages), more: d.more } : cur)); }
  }

  const lastMineId = [...conv.messages].reverse().find((m) => m.mine && !m.deleted)?.id;
  const seenBy = lastMineId ? conv.reads.filter((x) => x >= lastMineId).length : 0;
  const unreadFrom = conv.last_read;
  let lastDay = "";
  let dividerShown = false;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-cx-line px-3 py-2.5">
        <button className="text-[13px] text-cx-link lg:hidden" onClick={onBack} aria-label="Back to conversations">Back</button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[14px] font-semibold text-cx-text">{conv.is_hr && conv.kind === "desk" && !conv.mine_desk ? conv.subject_name : conv.title}</h2>
          <p className="truncate text-[12px] text-cx-muted">
            {conv.kind === "direct" && "Private: only you and this person can read it. HR and the account owner cannot."}
            {conv.kind === "group" && `${conv.members} people`}
            {conv.kind === "team" && `${conv.members} people. Made from your team structure.`}
            {conv.kind === "announce" && "Everyone can read. Only HR posts."}
            {conv.kind === "desk" && (conv.mine_desk ? "Your messages go to the HR team, who can read this thread." : `Question from ${conv.subject_name}. ${conv.status === "closed" ? "Closed." : conv.assigned_name ? `With ${conv.assigned_name}.` : "Not assigned."}`)}
            {conv.kind === "system" && "Messages from Eternity HR, only for you."}
          </p>
        </div>
        {conv.kind === "desk" && conv.is_hr && !conv.mine_desk && (
          <div className="flex items-center gap-1.5">
            <select aria-label="Assign to" className={`${inputCls} !w-auto`} value={conv.assigned_to ?? ""} onChange={async (e) => { const r = await deskSet(conv.id, "assign", e.target.value || null); if (r.error) setErr(r.error); else onReload(); }}>
              <option value="">Not assigned</option>{team.map((t) => <option key={t.user} value={t.user}>{t.name}</option>)}
            </select>
            <button className={btnGhost} onClick={async () => { const r = await deskSet(conv.id, conv.status === "open" ? "close" : "reopen", null); if (r.error) setErr(r.error); else onReload(); }}>{conv.status === "open" ? "Close" : "Reopen"}</button>
          </div>
        )}
        {conv.kind === "direct" && conv.other && (
          <button className={btnGhost} onClick={async () => { const r = await blockUser(conv.other!, !conv.blocked_by_me); if (r.error) setErr(r.error); else onReload(); }}>{conv.blocked_by_me ? "Unblock" : "Block"}</button>
        )}
        {conv.kind !== "system" && <a className={btnGhost} href={`/api/chat/export?c=${conv.id}`} title="Download this conversation as a text file">Export</a>}
        {conv.kind === "group" || conv.kind === "team" ? <button className={btnGhost} onClick={() => setShowInfo(!showInfo)}>People</button> : null}
      </div>

      {showInfo && (
        <GroupInfo conv={conv} members={members} onChanged={async () => { setMembers(await conversationMembers(conv.id)); onReload(); }} />
      )}

      <div ref={listRef} className="min-h-0 flex-1 space-y-1 overflow-y-auto px-4 py-3" onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
        {conv.more && <div className="text-center"><button className="text-[13px] text-cx-link hover:underline" onClick={older}>Show earlier messages</button></div>}
        {conv.messages.map((m) => {
          const d = dayOf(m.at); const head = d !== lastDay; lastDay = d;
          const divider = !dividerShown && !m.mine && m.id > unreadFrom && conv.last_read > 0 ? (dividerShown = true) : false;
          return (
            <div key={m.id}>
              {head && <p className="my-2 text-center text-[11.5px] text-cx-faint">{d}</p>}
              {divider && <p className="my-2 border-t border-cx-line pt-1 text-center text-[11.5px] font-medium text-cx-text-2">New</p>}
              <MessageView m={m} conv={conv} onReply={() => { setReply(m); setEditing(null); }} onEdit={() => { setEditing(m); setText(m.body ?? ""); setReply(null); }}
                onDeleted={poll} setErr={setErr} />
              {m.id === lastMineId && !m.deleted && (conv.kind === "direct" || conv.kind === "group" || conv.kind === "team") && (
                <p className="mt-0.5 text-right text-[11.5px] text-cx-faint">{seenBy > 0 ? (conv.kind === "direct" ? "Seen" : `Seen by ${seenBy}`) : "Sent"}</p>
              )}
            </div>
          );
        })}
        {!conv.messages.length && <p className="py-8 text-center text-[13px] text-cx-muted">{conv.kind === "desk" && conv.mine_desk ? "Ask HR anything about leave, payslips, letters or your records." : "No messages yet."}</p>}
        <div ref={endRef} />
      </div>

      {conv.can_post ? (
        <div className="border-t border-cx-line p-3">
          {reply && <p className="mb-1.5 flex justify-between rounded bg-cx-raised px-2 py-1 text-[12.5px] text-cx-text-2"><span className="truncate">Replying to {reply.name}: {reply.body ?? "deleted message"}</span><button onClick={() => setReply(null)} aria-label="Cancel reply" className="ml-2 text-cx-muted">x</button></p>}
          {editing && <p className="mb-1.5 flex justify-between rounded bg-cx-raised px-2 py-1 text-[12.5px] text-cx-text-2"><span>Changing your message</span><button onClick={() => { setEditing(null); setText(""); }} className="text-cx-muted">Cancel</button></p>}
          {file && <p className="mb-1.5 flex justify-between rounded bg-cx-raised px-2 py-1 text-[12.5px] text-cx-text-2"><span className="truncate">File: {file.name}</span><button onClick={() => setFile(null)} aria-label="Remove file" className="ml-2 text-cx-muted">x</button></p>}
          {suggestions.length > 0 && (
            <ul className="mb-1.5 rounded border border-cx-line bg-cx-card">
              {suggestions.map((s) => <li key={s.user}><button className="block w-full px-2 py-1 text-left text-[13px] hover:bg-cx-raised" onClick={() => { setText(text.replace(/@[^\s@]{0,30}$/, "@" + s.name + " ")); setMentions([...mentions, s]); }}>{s.name}</button></li>)}
            </ul>
          )}
          <div className="flex items-end gap-2">
            <label className="sr-only" htmlFor="chat-text">Message</label>
            <textarea id="chat-text" rows={2} value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} placeholder={canMention ? "Write a message. Type @ to mention someone." : "Write a message"}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }} className={`${inputCls} resize-none`} />
            {conv.files && !editing && (
              <label className={`${btnGhost} cursor-pointer`}>
                Attach<input type="file" className="sr-only" accept=".pdf,.doc,.docx,image/jpeg,image/png,image/webp" onChange={(e) => { const f = e.target.files?.[0] ?? null; if (f && f.size > 10 * 1024 * 1024) setErr("A file can be up to 10 MB."); else setFile(f); e.target.value = ""; }} />
              </label>
            )}
            <button className={btnPrimary} disabled={busy} onClick={send}>{editing ? "Save" : "Send"}</button>
          </div>
          {err && <p role="alert" className="mt-1.5 text-[13px] text-cx-bad">{err}</p>}
        </div>
      ) : (
        <p className="border-t border-cx-line px-4 py-3 text-[13px] text-cx-muted">{conv.why_not}</p>
      )}
    </div>
  );
}

function GroupInfo({ conv, members, onChanged }: { conv: Conv; members: { user: string; name: string; role: string }[]; onChanged: () => void }) {
  const p = usePeople();
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="max-h-56 overflow-y-auto border-b border-cx-line bg-cx-raised px-4 py-3 text-[13px]">
      <p className="mb-1 text-cx-text-2">{members.map((m) => m.name + (m.role === "admin" ? " (admin)" : "")).join(", ")}</p>
      {conv.kind === "group" && conv.can_manage && (
        <div className="space-y-1.5">
          <input value={p.q} onChange={(e) => p.setQ(e.target.value)} placeholder="Add a person" aria-label="Add a person" className={inputCls} />
          {p.q && p.list.filter((x) => !members.some((m) => m.user === x.user)).slice(0, 5).map((x) => (
            <button key={x.user} className="block text-cx-link hover:underline" onClick={async () => { const r = await updateGroup(conv.id, [x.user], []); if (r.error) setErr(r.error); else { p.setQ(""); onChanged(); } }}>Add {x.name}</button>
          ))}
          {members.filter((m) => m.role !== "admin").map((m) => (
            <button key={m.user} className="mr-3 text-cx-muted hover:text-cx-bad" onClick={async () => { const r = await updateGroup(conv.id, [], [m.user]); if (r.error) setErr(r.error); else onChanged(); }}>Remove {m.name}</button>
          ))}
          {err && <p role="alert" className="text-cx-bad">{err}</p>}
        </div>
      )}
    </div>
  );
}

function MessageView({ m, conv, onReply, onEdit, onDeleted, setErr }: { m: Msg; conv: Conv; onReply: () => void; onEdit: () => void; onDeleted: () => void; setErr: (s: string | null) => void }) {
  const [menu, setMenu] = useState(false);
  if (m.kind === "notice" && !m.card) {
    return (
      <p className="my-1 text-center text-[12.5px] text-cx-muted">
        {m.name === "Eternity HR" && conv.kind === "system" ? "" : ""}{m.body}{m.link && <> <a href={m.link} className="text-cx-link hover:underline">Open</a></>} <span className="text-cx-faint">{clock(m.at)}</span>
      </p>
    );
  }
  if (m.kind === "card" && m.card) return <CardView m={m} />;
  const mine = m.mine;
  return (
    <div className={`group flex ${mine ? "justify-end" : "justify-start"}`}>
      <div className={`max-w-[85%] rounded-md border px-3 py-1.5 ${mine ? "border-cx-line-strong bg-cx-sel" : "border-cx-line bg-cx-card"} ${m.mentioned_me ? "ring-1 ring-cx-text" : ""}`}>
        {!mine && <p className="text-[12px] font-medium text-cx-text-2">{m.name}</p>}
        {m.reply && <p className="mb-1 border-l-2 border-cx-line-strong pl-2 text-[12px] text-cx-muted"><b className="font-medium">{m.reply.name}</b>: {m.reply.body ?? "deleted message"}</p>}
        {m.deleted ? <p className="text-[13px] italic text-cx-muted">This message was deleted</p> : (
          <>
            {m.body && <p className="whitespace-pre-wrap break-words text-[13.5px] text-cx-text">{renderBody(m)}</p>}
            {m.att && <button className="mt-1 block text-[13px] text-cx-link hover:underline" onClick={async () => { const r = await chatFileLink(m.id); if (r.error !== undefined) setErr(r.error); else window.open(r.url, "_blank", "noopener"); }}>{m.att.name} ({Math.max(1, Math.round((m.att.size ?? 0) / 1024))} KB)</button>}
          </>
        )}
        <p className="mt-0.5 flex items-center justify-end gap-2 text-[11px] text-cx-faint">
          {m.edited && !m.deleted && <span>edited</span>}<span>{clock(m.at)}</span>
          {!m.deleted && conv.can_post && <button onClick={() => setMenu(!menu)} aria-label="Message actions" aria-expanded={menu} className="text-cx-muted hover:text-cx-text">More</button>}
        </p>
        {menu && (
          <p className="mt-1 flex flex-wrap justify-end gap-3 text-[12.5px]">
            <button className="text-cx-link hover:underline" onClick={() => { setMenu(false); onReply(); }}>Reply</button>
            {m.can_edit && m.body !== null && <button className="text-cx-link hover:underline" onClick={() => { setMenu(false); onEdit(); }}>Change</button>}
            {m.can_edit && <button className="text-cx-muted hover:text-cx-bad" onClick={async () => { setMenu(false); const r = await deleteMessage(m.id); if (r.error) setErr(r.error); else onDeleted(); }}>Delete</button>}
            {!mine && m.sender && <button className="text-cx-muted hover:text-cx-bad" onClick={async () => {
              const why = window.prompt("What is wrong with this message? HR will see this message and your note, not the rest of the chat.");
              setMenu(false); if (!why) return; const r = await reportMessage(m.id, why); setErr(r.error ?? null); if (!r.error) window.alert("Reported to HR.");
            }}>Report</button>}
          </p>
        )}
      </div>
    </div>
  );
}

function CardView({ m }: { m: Msg }) {
  const c = m.card!;
  const [note, setNote] = useState("");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function decide(approve: boolean) {
    if (!approve && !asking) { setAsking(true); return; }
    setBusy(true); setErr(null);
    const r = await decideCard(c.kind, c.ref, approve, note);
    setBusy(false);
    if (r.error) setErr(r.error); else setAsking(false);
  }
  return (
    <div className="my-1.5 rounded-md border border-cx-line-strong bg-cx-card p-3">
      <p className="text-[12px] text-cx-muted">Eternity HR, {clock(m.at)}</p>
      <p className="text-[13.5px] font-medium text-cx-text">{c.title}</p>
      <p className="text-[13px] text-cx-text-2">{c.detail}</p>
      <p className="mt-1 text-[12.5px] text-cx-muted">{STATUS_LABEL[c.status] ?? c.status}{!c.open && " (decided)"}</p>
      {c.can_act && (
        <div className="mt-2 space-y-2">
          {asking && <><label className="sr-only" htmlFor={`n-${m.id}`}>Note</label><input id={`n-${m.id}`} className={inputCls} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder={c.kind === "claim" ? "Reason *" : "Reason (optional)"} /></>}
          <div className="flex gap-2">
            {!asking && <button className={btnPrimary} disabled={busy} onClick={() => decide(true)}>Approve</button>}
            <button className={btnGhost} disabled={busy} onClick={() => decide(false)}>{asking ? "Confirm decline" : "Decline"}</button>
            {asking && <button className={btnGhost} onClick={() => setAsking(false)}>Back</button>}
            <a href={c.link} className="self-center text-[13px] text-cx-link hover:underline">Open</a>
          </div>
        </div>
      )}
      {err && <p role="alert" className="mt-1 text-[13px] text-cx-bad">{err}</p>}
    </div>
  );
}
