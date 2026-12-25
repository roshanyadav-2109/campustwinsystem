"use client";
// Settings (design view "settings"): Notifications, quiet hours, privacy, pause, Save; and "Your data".
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Ic } from "@/components/talk/icons";
import { Modal, MsgBox, Tog, useLayer, useToast } from "@/components/talk/ui";
import { useTalk } from "@/components/talk/app";
import { deleteMine, myData, prefGet, prefSave, spaceFollow, type Prefs } from "@/lib/talk-live";

const QD = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const PRESETS: [string, number[]][] = [["Every day", [1, 2, 3, 4, 5, 6, 7]], ["Weekdays", [1, 2, 3, 4, 5]], ["Weekends", [6, 7]]];
const t12 = (v: string) => { const [h0, m] = v.split(":").map(Number); const am = h0 < 12; const h = h0 % 12 || 12; return `${h}${m ? ":" + String(m).padStart(2, "0") : ""}${am ? " am" : " pm"}`; };
const presetOf = (d: number[]) => { const s = [...d].sort().join(","); const i = PRESETS.findIndex(([, x]) => x.join(",") === s); return i < 0 ? 3 : i; };
const daysText = (d: number[]) => { const s = [...d].sort().join(","); return s === "1,2,3,4,5,6,7" ? "every day" : s === "1,2,3,4,5" ? "weekdays" : s === "6,7" ? "weekends" : !d.length ? "no days" : [...d].sort().map((x) => QD[x - 1]).join(", "); };

function Row({ label, help, children, id, helpId }: { label: string; help?: React.ReactNode; children: React.ReactNode; id?: string; helpId?: string }) {
  return (
    <div className="srow" id={id}>
      <div className="sl"><b>{label}</b>{help !== undefined && <span id={helpId}>{help}</span>}</div>
      <div className="sc">{children}</div>
    </div>
  );
}
function Sec({ h, children, label }: { h: string; children: React.ReactNode; label?: string }) {
  return <section className="ssec" aria-label={label}><h2>{h}</h2><div className="srows">{children}</div></section>;
}

export function SettingsScreen() {
  const { home, spaces, erp } = useTalk();
  const toast = useToast();
  const layer = useLayer();
  const [tab, setTab] = useState("Notifications");
  const [p, setP] = useState<Prefs | null>(null);
  const [saved, setSaved] = useState<Prefs | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [preset, setPreset] = useState(1);
  const seg = useRef<HTMLDivElement>(null);
  const [ind, setInd] = useState<{ w: number; x: number } | null>(null);
  useEffect(() => { prefGet().then((r) => { if (r.ok) { setP(r.data); setSaved(r.data); setPreset(presetOf(r.data.quiet_days)); } else setErr(r.error); }); }, []);
  useLayoutEffect(() => {
    const el = seg.current; if (!el) return;
    const b = el.querySelectorAll("button")[preset] as HTMLElement | undefined; if (!b) return;
    const r = b.getBoundingClientRect(), r0 = el.getBoundingClientRect();
    setInd({ w: r.width, x: r.left - r0.left - 4 });
  }, [preset, p, tab]);
  if (err) return <div className="in settings"><h1 className="sr-only">Settings</h1><MsgBox type="err" lead="Couldn’t load." detail={err} /></div>;
  if (!p) return <div className="in settings"><h1 className="sr-only">Settings</h1></div>;
  const set = (x: Partial<Prefs>) => setP({ ...p, ...x });
  const save = async (x: Partial<Prefs> = p, quiet = false) => {
    const { spaces: _s, ...rest } = { ...p, ...x }; void _s;
    const r = await prefSave(rest);
    if (!r.ok) { toast(r.error, { type: "err" }); return; }
    setP(r.data); setSaved(r.data);
    if (!quiet) toast("Saved.");
  };
  const snooze = async (label: string, until: Date | null) => {
    await save({ paused_until: until ? until.toISOString() : null }, true);
    toast(until ? `Paused ${label}.` : "Notifications are back on.", { type: "info" });
  };
  const tomorrow7 = () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(7, 0, 0, 0); return d; };
  const leaveable = spaces.filter((s) => s.kind === "campus" && s.state === "current");
  const confirm = (title: string, detail: string, verb: string, typed: boolean, run: () => Promise<void>) => {
    let ok = !typed;
    layer.open(
      <Modal alert title={title} foot={<>
        <button className="btn ghost" style={{ marginLeft: "auto" }} onClick={layer.close}>Cancel</button>
        <button className="btn danger" id="tk-danger" disabled={typed} onClick={async () => { if (!ok) return; layer.close(); await run(); }}>{verb}</button></>}>
        <p className="sec" style={{ margin: 0 }}>{detail}</p>
        {typed && <><label className="lbl2">Type DELETE to confirm</label>
          <input className="field" onChange={(e) => { ok = e.target.value === "DELETE"; (document.getElementById("tk-danger") as HTMLButtonElement | null)!.disabled = !ok; }} /></>}
      </Modal>);
  };
  const download = async () => {
    const r = await myData();
    if (!r.ok) { toast(r.error, { type: "err" }); return; }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(r.data, null, 2)], { type: "application/json" }));
    a.download = "my-talk-posts.json"; a.click();
    toast("Your file is downloading.", { type: "info" });
  };
  const paused = p.paused_until && new Date(p.paused_until) > new Date();
  const dirty = JSON.stringify(p) !== JSON.stringify(saved);
  return (
    <div className="in settings">
      <h1 className="sr-only">Settings</h1>
      <div className="tabs" style={{ marginTop: 16 }}>
        {["Notifications", "Profile", ...(home.me.admin ? ["TALK admin"] : [])].map((t) => <button key={t} className={tab === t ? "sel" : ""} onClick={() => setTab(t)}>{t}</button>)}
      </div>
      {tab === "Profile" ? (
        <Sec h="Profile">
          <Row label="Name and photo" help="They come from your institution’s records; ask your office to change them."><span className="sec">{home.me.kind === "staff" ? "Staff" : "Student"}</span></Row>
          <Row label="Show me in rankings" help="When off, others see “Hidden”. You still see your own rank."><Tog on={p.show_in_rankings} label="Show me in rankings" onChange={(v) => save({ show_in_rankings: v })} /></Row>
        </Sec>
      ) : tab === "TALK admin" ? (
        <Sec h="TALK admin">
          <Row label="Name, address, categories and moderators" help="Managed in CampusTwin settings.">
            {erp && <a className="btn sm" href={erp + "/settings/talk"} target="_blank" rel="noopener noreferrer"><Ic k="open" s={16} />Open</a>}
          </Row>
        </Sec>
      ) : (
        <>
          <Sec h="Notify me about">
            <Row label="Replies to my posts"><Tog on={p.replies} label="Replies to my posts" onChange={(v) => set({ replies: v })} /></Row>
            <Row label="Mentions of me" help="Staff mentions come through in quiet hours."><Tog on={p.mentions} label="Mentions of me" onChange={(v) => set({ mentions: v })} /></Row>
            <Row label="New topics in my spaces" help={p.spaces.length > 2 ? `${p.spaces[0]} and ${p.spaces.length - 1} more` : p.spaces.join(" and ")}><Tog on={p.new_in_spaces} label="New topics in my spaces" onChange={(v) => set({ new_in_spaces: v })} /></Row>
            <Row label="A solution in topics I follow"><Tog on={p.solutions} label="A solution in topics I follow" onChange={(v) => set({ solutions: v })} /></Row>
            <Row label="Notices from the office"><Tog on lock label="Notices from the office" /></Row>
          </Sec>
          <Sec h="Quiet hours">
            <Row label="Pause at night" help={p.quiet_on ? `Paused ${t12(p.quiet_from)} – ${t12(p.quiet_to)}, ${daysText(p.quiet_days)}` : "Off"} helpId="qsum">
              <Tog on={p.quiet_on} label="Pause at night" onChange={(v) => set({ quiet_on: v })} /></Row>
            <Row label="Hours">
              <span className="qf"><input className="field" type="time" value={p.quiet_from} aria-label="From" onChange={(e) => set({ quiet_from: e.target.value })} /><span className="ter">to</span>
                <input className="field" type="time" value={p.quiet_to} aria-label="To" onChange={(e) => set({ quiet_to: e.target.value })} /></span></Row>
            <Row label="Days">
              <div className="tkseg qseg" role="group" aria-label="Days" ref={seg}>
                <i style={ind ? { width: ind.w, transform: `translateX(${ind.x}px)` } : undefined} />
                {["Every day", "Weekdays", "Weekends", "Custom"].map((d, i) => <button key={d} className={preset === i ? "sel" : ""} onClick={() => { setPreset(i); if (i < 3) set({ quiet_days: PRESETS[i][1] }); }}>{d}</button>)}
              </div></Row>
            {preset === 3 && (
              <Row label="Custom days" id="qdays">
                <div className="daychips" role="group" aria-label="Choose days">
                  {QD.map((d, i) => { const on = p.quiet_days.includes(i + 1);
                    return <button key={d} className={`chip${on ? " sel" : ""}`} aria-pressed={on} onClick={() => set({ quiet_days: on ? p.quiet_days.filter((x) => x !== i + 1) : [...p.quiet_days, i + 1] })}>{d}</button>; })}
                </div></Row>
            )}
          </Sec>
          <Sec h="Privacy">
            <Row label="Show me in rankings" help="When off, others see “Hidden”. You still see your own rank."><Tog on={p.show_in_rankings} label="Show me in rankings" onChange={(v) => set({ show_in_rankings: v })} /></Row>
          </Sec>
          <Sec h="Pause notifications">
            <Row label="Pause for" helpId="snz" help={paused ? <>Paused until {new Date(p.paused_until!).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}.{" "}
              <button onClick={() => snooze("", null)} style={{ color: "var(--ink)", textDecoration: "underline", font: "inherit" }}>Resume now</button></> : ""}>
              <div className="snooze">
                <button className="btn sm" onClick={() => snooze("for 1 hour", new Date(Date.now() + 3600e3))}>1 hour</button>
                <button className="btn sm" onClick={() => snooze("until 7 am tomorrow", tomorrow7())}>Until tomorrow</button>
                <button className="btn sm" onClick={() => snooze("for a week", new Date(Date.now() + 7 * 86400e3))}>1 week</button>
              </div></Row>
          </Sec>
          <div className="sfoot">
            <button className="btn pri" disabled={!dirty} onClick={() => save()}>Save</button>
            <button className="btn ghost" disabled={!dirty} onClick={() => { setP(saved); if (saved) setPreset(presetOf(saved.quiet_days)); }}>Cancel</button>
          </div>
          <Sec h="Your data" label="Your data">
            <Row label="Download my data" help="Your topics, replies and likes as a file."><button className="btn sm" onClick={download}><Ic k="open" s={16} />Download</button></Row>
            <Row label="Leave a space" help="You stop seeing its notifications. Course and class spaces can’t be left.">
              <LeaveSpace options={leaveable.map((s) => ({ id: s.id, name: s.name }))} onLeave={(id, name) => confirm(`Leave ${name}?`, "You can follow it again from its page.", "Leave", false, async () => {
                const r = await spaceFollow(id, false, "off"); toast(r.ok ? `You left ${name}.` : r.error, { type: r.ok ? "ok" : "err" }); })} /></Row>
            <Row label="Delete my TALK posts" help="Your topics and replies are removed. Replies from others stay.">
              <button className="btn sm danger" onClick={() => confirm("Delete all your TALK posts?", "Every topic and reply you wrote is deleted. It can’t be undone.", "Delete my posts", true, async () => {
                const r = await deleteMine(); toast(r.ok ? `Deleted ${r.data.topics} topics and ${r.data.replies} replies.` : r.error, { type: r.ok ? "ok" : "err" }); })}>
                <Ic k="trash" s={16} />Delete</button></Row>
          </Sec>
        </>
      )}
    </div>
  );
}
function LeaveSpace({ options, onLeave }: { options: { id: number; name: string }[]; onLeave: (id: number, name: string) => void }) {
  const [sel, setSel] = useState(options[0]?.id ?? 0);
  if (!options.length) return <span className="sec" style={{ font: "var(--fs13)" }}>Nothing to leave</span>;
  const pick = options.find((o) => o.id === sel) ?? options[0];
  return (
    <>
      <select className="field" style={{ width: "auto" }} aria-label="Space" value={pick.id} onChange={(e) => setSel(Number(e.target.value))}>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
      <button className="btn sm danger" style={{ marginLeft: 12 }} onClick={() => onLeave(pick.id, pick.name)}>Leave</button>
    </>
  );
}
