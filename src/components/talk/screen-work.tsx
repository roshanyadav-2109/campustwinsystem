"use client";
// Staff workspace (design views "inbox" and "mentions"). Waiting on you: only what this person can decide, each with the
// rule of the function that decides it (0810 talk_waiting). Decisions are committed after a short undo window.
import { useEffect, useRef, useState } from "react";
import { Ic } from "@/components/talk/icons";
import { Av, Empty, MsgBox, ago, day, useToast } from "@/components/talk/ui";
import { L, useTalk } from "@/components/talk/app";
import { listTopics, rpc, waiting, type TopicRow, type Waiting } from "@/lib/talk-live";

const range = (a: string, b: string) => {
  const f = (d: string) => day(d + "T00:00:00");
  return a === b ? f(a) : `${f(a).split(" ")[0]}–${f(b)}`;
};
const KIND: Record<string, string> = { medical: "Medical leave", on_duty: "Event or sports", leave: "Leave" };
type Item = { key: string; kind: "leave" | "staff" | "final" | "doubts" | "desk"; id: number; who: string; sub: string; ln: React.ReactNode; why?: string | null; course?: string; title?: string };
const UNDO_MS = 5000;

export function InboxScreen() {
  const { erp, setWaitingN } = useTalk();
  const toast = useToast();
  const [w, setW] = useState<Waiting | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<Record<string, string>>({});
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [decline, setDecline] = useState<string | null>(null);
  const [answer, setAnswer] = useState<string | null>(null);
  // decisions inside their undo window: the timer and what it sends (sent at once if the person leaves the screen)
  const pending = useRef(new Map<string, { t: ReturnType<typeof setTimeout>; send: () => void }>());
  const load = () => waiting().then((r) => (r.ok ? setW(r.data) : setErr(r.error)));
  useEffect(() => {
    load();
    const p = pending.current;
    const flush = () => { p.forEach((x) => { clearTimeout(x.t); x.send(); }); p.clear(); };
    window.addEventListener("pagehide", flush);
    return () => { window.removeEventListener("pagehide", flush); flush(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (err) return <div className="in"><div className="pad"><MsgBox type="err" lead="Couldn’t load." detail={err} /></div></div>;
  if (!w) return <div className="in"><div className="pad"><div className="skel" style={{ height: 28, width: 200 }} /></div></div>;
  const leave: Item[] = w.student_leave.map((x) => ({ key: `l${x.id}`, kind: "leave", id: x.id, who: x.student, sub: x.section,
    ln: `${range(x.from, x.to)} · ${KIND[x.kind ?? ""] ?? "Leave"}${x.proof ? " · proof attached" : ""}`, why: x.reason }));
  const staff: Item[] = w.staff_step.map((x) => ({ key: `s${x.id}`, kind: "staff", id: x.id, who: x.staff, sub: x.type ?? "Staff leave",
    ln: `${range(x.from, x.to)} · ${x.days} day${x.days === 1 ? "" : "s"} · as ${x.step === "dean" ? "Dean" : "Head of Department"}`, why: x.reason }));
  const final: Item[] = w.staff_final.map((x) => ({ key: `f${x.id}`, kind: "final", id: x.id, who: x.staff, sub: x.type ?? "Staff leave",
    ln: `${range(x.from, x.to)} · ${x.days} day${x.days === 1 ? "" : "s"} · decided in HR`, why: x.reason }));
  const doubts: Item[] = w.doubts.map((x) => ({ key: `d${x.id}`, kind: "doubts", id: x.id, who: "", sub: "", course: x.course, title: x.title,
    ln: <>{ago(x.at)} · {x.why === "flagged" || x.why === "reported" ? <span className="flagged"><span className="errdot" />Reported</span> : "no answer yet"}</> }));
  const desk: Item[] = w.desk.map((x) => ({ key: `k${x.id}`, kind: "desk", id: Number(x.id), who: String(x.requester ?? ""), sub: "", title: String(x.subject ?? ""),
    ln: [x.requester, x.type, x.ref, x.created_at ? ago(String(x.created_at)) : null].filter(Boolean).join(" · ") }));
  const total = leave.length + staff.length + final.length + doubts.length + desk.length - Object.keys(done).length;

  // decisions wait UNDO_MS before they are sent, so Undo is real
  const commit = (it: Item, word: string, send: () => Promise<{ ok: boolean; error?: string }>) => {
    setDone((d) => ({ ...d, [it.key]: word }));
    setWaitingN(Math.max(0, total - 1));
    const go = async () => {
      pending.current.delete(it.key);
      const r = await send();
      if (!r.ok) { toast((r as { error: string }).error, { type: "err" }); setDone((d) => { const n = { ...d }; delete n[it.key]; return n; }); }
    };
    pending.current.set(it.key, { t: setTimeout(go, UNDO_MS), send: () => { void go(); } });
    toast(`${word}${it.who ? ` for ${it.who}` : ""}.`, { undo: () => undo(it) });
  };
  const undo = (it: Item) => {
    const x = pending.current.get(it.key);
    if (x) { clearTimeout(x.t); pending.current.delete(it.key); }
    setDone((d) => { const n = { ...d }; delete n[it.key]; return n; });
    toast("Undone.", { type: "info" });
  };
  const approve = (it: Item) => commit(it, it.kind === "leave" ? "Approved" : "Recommended",
    () => it.kind === "leave" ? rpc("decide_student_leave", { p_id: it.id, p_status: "approved", p_note: null }, "Could not approve.")
      : rpc("advance_staff_leave", { p_id: it.id, p_approve: true, p_note: null }, "Could not recommend."));
  const refuse = (it: Item, note: string) => commit(it, it.kind === "leave" ? "Declined" : "Refused",
    () => it.kind === "leave" ? rpc("decide_student_leave", { p_id: it.id, p_status: "rejected", p_note: note }, "Could not decline.")
      : rpc("advance_staff_leave", { p_id: it.id, p_approve: false, p_note: note }, "Could not refuse."));
  const deskReply = (it: Item, body: string | null) => commit(it, body ? "Replied and resolved" : "Resolved", async () => {
    const r = await rpc<string | null>("desk_req_reply", { p_product: "campustwin", p_org: null, p_ticket: it.id, p_body: body, p_then: "resolved", p_idem: `talk-${it.id}-${Date.now()}` }, "Could not reply.");
    return r.ok && r.data ? { ok: false, error: r.data } : r;
  });
  const boardAnswer = (it: Item, body: string) => commit(it, "Answered", () => rpc("post_reply", { p_thread: it.id, p_body: body, p_anonymous: false }, "Could not answer."));

  const selAll = () => setSel(new Set(leave.filter((x) => !done[x.key]).map((x) => x.key)));
  const bulkApprove = () => { leave.filter((x) => sel.has(x.key)).forEach(approve); setSel(new Set()); };
  const erpLink = (path: string) => (erp ? erp.replace(/\/dashboard$/, "") + path : path);

  const row = (it: Item) => {
    const d = done[it.key];
    const person = it.kind === "leave" || it.kind === "staff" || it.kind === "final";
    const ico = it.kind === "doubts" ? "question" : "ticket";
    return (
      <div className={`witem${d ? " done" : ""}`} id={it.key} key={it.key}>
        {it.kind === "leave" ? <input type="checkbox" className="chk" aria-label={`Select ${it.who}`} checked={sel.has(it.key)} disabled={!!d}
          onChange={(e) => { const n = new Set(sel); if (e.target.checked) n.add(it.key); else n.delete(it.key); setSel(n); }} /> : <span />}
        {person ? <Av n={it.who} s={40} /> : <span className="kind"><Ic k={ico} /></span>}
        <div>
          {person ? <><div className="nm">{it.who} <span>· {it.sub}</span></div><div className="ln">{it.ln}</div>{it.why && <div className="why">{it.why}</div>}</>
            : it.kind === "doubts" ? <><div className="nm"><span className="course">{it.course}</span>{it.title}</div><div className="ln">{it.ln}</div></>
            : <><div className="nm">{it.title}</div><div className="ln">{it.ln}</div></>}
          {answer === it.key && (
            <AnswerBox desk={it.kind === "desk"} who={it.who} onCancel={() => setAnswer(null)}
              onSend={(body) => { setAnswer(null); if (it.kind === "desk") deskReply(it, body); else boardAnswer(it, body); }} />
          )}
        </div>
        <div className="do">
          {decline === it.key ? (
            <DeclineBox verb={it.kind === "leave" ? "Decline" : "Refuse"} onSend={(note) => { setDecline(null); refuse(it, note); }} onCancel={() => setDecline(null)} />
          ) : it.kind === "leave" || it.kind === "staff" ? (
            <>
              <button className="btn go sm" onClick={() => approve(it)}><Ic k="check" s={16} />{it.kind === "leave" ? "Approve" : "Recommend"}</button>
              <button className="btn sm" onClick={() => setDecline(it.key)}>{it.kind === "leave" ? "Decline" : "Refuse"}</button>
              <a className="ib sm" href={erpLink(it.kind === "leave" ? "/dashboard/leave" : "/dashboard/hr")} target="_blank" rel="noopener noreferrer" title="Open in CampusTwin" aria-label="Open in CampusTwin"><Ic k="open" s={18} /></a>
            </>
          ) : it.kind === "final" ? (
            <a className="btn sm" href={erpLink("/dashboard/hr")} target="_blank" rel="noopener noreferrer"><Ic k="open" s={16} />Open in HR</a>
          ) : it.kind === "doubts" ? (
            <>
              <button className="btn pri sm" onClick={() => setAnswer(it.key)}><Ic k="reply" s={16} />Answer</button>
              <a className="ib sm" href={erpLink(`/dashboard/discuss?t=${it.id}`)} target="_blank" rel="noopener noreferrer" title="Open the course board" aria-label="Open the course board"><Ic k="open" s={18} /></a>
            </>
          ) : (
            <>
              <button className="btn pri sm" onClick={() => setAnswer(it.key)}><Ic k="reply" s={16} />Reply</button>
              <button className="btn sm" onClick={() => deskReply(it, null)}>Resolve</button>
              <a className="ib sm" href={erpLink("/dashboard/requests")} target="_blank" rel="noopener noreferrer" title="Open the request" aria-label="Open the request"><Ic k="open" s={18} /></a>
            </>
          )}
        </div>
        <div className="donemark"><span className="t">{d}</span><button className="btn ghost sm" onClick={() => undo(it)}><Ic k="undo" s={16} />Undo</button></div>
      </div>
    );
  };
  const section = (title: string, items: Item[], actions?: React.ReactNode) => items.length === 0 ? null : (
    <section className="wsec"><div className="wsh"><h2>{title}</h2><span className="cnt">{items.filter((x) => !done[x.key]).length}</span>{actions && <span className="r">{actions}</span>}</div>{items.map(row)}</section>
  );
  return (
    <div className="in">
      <div className="pad" style={{ paddingBottom: 0, display: "flex", alignItems: "center", gap: 8 }}><h1 className="page">Waiting on you</h1><span className={`cnt${total ? "" : " zero"}`}>{total}</span></div>
      <div id="bulkbar">
        {sel.size > 0 && (
          <div className="bulk"><b>{sel.size} selected</b><button className="btn ghost sm" onClick={() => setSel(new Set())}>Clear</button>
            <button className="btn go sm" style={{ marginLeft: "auto" }} onClick={bulkApprove}><Ic k="check" s={16} />Approve {sel.size}</button></div>
        )}
      </div>
      {total === 0 && Object.keys(done).length === 0 && <Empty t="Nothing is waiting on you." />}
      {section("Student leave", leave, leave.length > 1 ? <button className="btn ghost sm" onClick={selAll}>Select all</button> : undefined)}
      {section("Staff leave to recommend", staff)}
      {section("Staff leave to decide", final)}
      {section("Unanswered questions", doubts)}
      {section("Desk requests", desk)}
    </div>
  );
}
function DeclineBox({ verb, onSend, onCancel }: { verb: string; onSend: (note: string) => void; onCancel: () => void }) {
  const [v, setV] = useState("");
  return (
    <>
      <label className="lbl2" style={{ margin: 0 }}>Reason <span style={{ color: "var(--danger)" }}>*</span></label>
      <input className="field" style={{ width: 220 }} placeholder="Why? They see this." autoFocus value={v} onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape") onCancel(); if (e.key === "Enter" && v.trim()) onSend(v.trim()); }} />
      <button className="btn sm danger" disabled={!v.trim()} onClick={() => onSend(v.trim())}>{verb}</button>
    </>
  );
}
function AnswerBox({ desk, who, onSend, onCancel }: { desk: boolean; who: string; onSend: (b: string) => void; onCancel: () => void }) {
  const [v, setV] = useState("");
  return (
    <div className="expand">
      <label className="lbl2" style={{ marginTop: 0 }}>{desk ? "Reply" : "Answer"} <span style={{ color: "var(--danger)" }}>*</span></label>
      <textarea className="field" style={{ minHeight: 90 }} placeholder={desk ? `Reply to ${who.split(" ")[0] || "them"}` : "Your answer"} autoFocus value={v} onChange={(e) => setV(e.target.value)} />
      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
        <button className="btn pri sm" disabled={!v.trim()} onClick={() => onSend(v.trim())}><Ic k="send" s={16} />{desk ? "Reply and resolve" : "Send answer"}</button>
        <button className="btn ghost sm" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

export function MentionsScreen() {
  const [rows, setRows] = useState<TopicRow[] | null>(null);
  useEffect(() => { listTopics({ category: null, tag: null, campus: null, sort: "latest", q: "", offset: 0, filter: "mentions" }).then((r) => setRows(r.ok ? r.data : [])); }, []);
  return (
    <div className="in">
      <div className="pad" style={{ paddingBottom: 8 }}><h1 className="page">Mentions</h1></div>
      {rows === null ? null : rows.length === 0 ? <Empty t="No mentions yet." /> : rows.map((x) => (
        <L key={x.id} to={{ v: "topic", id: x.id }} className="witem" style={{ gridTemplateColumns: "40px minmax(0,1fr) auto" }}>
          <Av n={x.author} s={40} />
          <div><div className="nm" style={x.unread ? { fontWeight: 600 } : undefined}>{x.title}</div><div className="ln">{x.author} · “{x.snippet.slice(0, 120)}”</div></div>
          <div className="ln" style={{ display: "flex", gap: 8, alignItems: "center" }}>{x.unread && <span className="dot" />}{ago(x.last_activity_at)}</div>
        </L>
      ))}
    </div>
  );
}
