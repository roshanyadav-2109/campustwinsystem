"use client";
import { startTransition, useRef, useState } from "react";
import { ActionForm, Submit, type ActionResult } from "@/components/action-form";
import { AttachmentPicker } from "@/components/attachment-picker";
import { inputCls, btnPrimary, btnGhost } from "@/components/ui";
import { ArticlePicker } from "@/components/article-picker";

type Presign = Parameters<typeof AttachmentPicker>[0]["presign"];
type Action = (prev: ActionResult, form: FormData) => Promise<ActionResult>;

// The agent's reply box: reply to the requester, an internal note, or (on confidential cases) a formal notice; canned replies fill the
// text (already filled in with this request's details); the status can change with the message; files go straight to storage.
// `saveCanned` + `places`: "Save as canned reply" stores the typed text for reuse, with this request's details turned back
// into placeholders ({requester}, {number}, {agent}, {org}) so it fits the next request too.
export function ReplyBox({ action, ticketId, firstName, canned, agents, presign, confidential, storage, saveCanned, places }: {
  action: Action; ticketId: number; firstName: string; canned: { id: number; name: string; body: string }[]; agents: { id: string; name: string }[];
  presign: Presign; confidential: boolean; storage: boolean; saveCanned?: Action; places?: Record<string, string>;
}) {
  const [mode, setMode] = useState("reply");
  const area = useRef<HTMLTextAreaElement>(null);
  const [naming, setNaming] = useState(false);
  const [cname, setCname] = useState("");
  const [cerr, setCerr] = useState("");
  const [saving, setSaving] = useState(false);
  const keep = () => {
    let body = area.current?.value.trim() ?? "";
    if (!body) { setCerr("Write the reply first."); return; }
    if (!cname.trim()) { setCerr("Give it a short name."); return; }
    for (const [ph, val] of Object.entries(places ?? {}).filter(([, v]) => v && v.trim().length >= 3).sort((a, b) => b[1].length - a[1].length)) body = body.split(val).join(ph);
    const fd = new FormData();
    fd.set("name", cname.trim().slice(0, 100)); fd.set("body", body.slice(0, 4000)); fd.set("scope", "personal");
    setSaving(true); setCerr("");
    startTransition(async () => {
      const r = await saveCanned?.(null, fd);
      setSaving(false);
      if (r?.error) { setCerr(r.error); return; }
      window.dispatchEvent(new CustomEvent("eternity:toast", { detail: "Saved as a canned reply (only you can use it; share it from Canned replies)." }));
      setNaming(false); setCname("");
    });
  };
  const insert = (id: string) => {
    const c = canned.find((x) => String(x.id) === id);
    if (c && area.current) { area.current.value = (area.current.value ? area.current.value + "\n\n" : "") + c.body; area.current.focus(); }
  };
  return (
    <ActionForm action={action} reset className="space-y-3">
      <input type="hidden" name="id" value={ticketId} />
      <div className="flex flex-wrap items-center gap-3">
        <fieldset className="flex flex-wrap gap-3 text-[13.5px] text-cx-text-2">
          <legend className="sr-only">Who sees it</legend>
          <label className="flex items-center gap-1.5"><input type="radio" name="mode" value="reply" checked={mode === "reply"} onChange={() => setMode("reply")} className="accent-cx-text" /> Reply to {firstName}</label>
          <label className="flex items-center gap-1.5"><input type="radio" name="mode" value="note" checked={mode === "note"} onChange={() => setMode("note")} className="accent-cx-text" /> Internal note</label>
          {confidential && <label className="flex items-center gap-1.5"><input type="radio" name="mode" value="formal" checked={mode === "formal"} onChange={() => setMode("formal")} className="accent-cx-text" /> Formal notice to requester</label>}
        </fieldset>
        {canned.length > 0 && (
          <select aria-label="Insert a canned reply" defaultValue="" onChange={(e) => { insert(e.target.value); e.target.value = ""; }} className="ml-auto h-8 rounded-md border border-cx-line-strong bg-cx-card px-2 text-[13px] text-cx-text">
            <option value="">Canned reply</option>{canned.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
      </div>
      <label htmlFor="body" className="sr-only">Message</label>
      <ArticlePicker target="body" />
      <textarea ref={area} id="body" name="body" rows={6} maxLength={8000} required
        onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} className={`${inputCls} ${mode === "note" ? "border-dashed bg-cx-warn/[0.05]" : ""}`} />
      {saveCanned && mode !== "note" && (
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          {!naming ? <button type="button" onClick={() => { setNaming(true); setCerr(""); }} className="text-cx-link hover:underline">Save as canned reply</button> : <>
            <input value={cname} onChange={(e) => setCname(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); keep(); } }} maxLength={100} placeholder="Name for this canned reply" aria-label="Name for this canned reply" autoFocus className="h-8 w-60 rounded-md border border-cx-line-strong bg-cx-card px-2 text-[13px] text-cx-text" />
            <button type="button" disabled={saving} onClick={keep} className={btnGhost}>{saving ? "Saving" : "Save"}</button>
            <button type="button" onClick={() => { setNaming(false); setCerr(""); }} className="text-cx-muted hover:underline">Cancel</button>
          </>}
          {cerr && <span role="alert" className="text-cx-bad">{cerr}</span>}
        </div>
      )}
      {mode === "note" && agents.length > 0 && (
        <details className="text-[13px] text-cx-text-2"><summary className="cursor-pointer">Mention a colleague</summary>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">{agents.map((a) => <label key={a.id} className="flex items-center gap-1.5"><input type="checkbox" name="mention" value={a.id} className="accent-cx-text" /> {a.name}</label>)}</div>
        </details>
      )}
      {storage && <AttachmentPicker presign={presign} media />}
      <div className="flex flex-wrap items-center gap-2">
        <Submit className={btnPrimary} pending="Sending">{mode === "note" ? "Add note" : "Send"}</Submit>
        {mode !== "note" && <>
          <button type="submit" name="then" value="resolved" className={btnGhost}>Send and resolve</button>
          <button type="submit" name="then" value="waiting" className={btnGhost}>Send and wait for requester</button>
        </>}
        <select name="then" defaultValue="" aria-label="Set the status with this message" className="h-8 rounded-md border border-cx-line-strong bg-cx-card px-2 text-[13px] text-cx-text">
          <option value="">Keep the status</option><option value="in_progress">Set: in progress</option><option value="on_hold">Set: on hold</option><option value="open">Set: open</option>
        </select>
      </div>
      <p className="text-[12px] text-cx-faint">{mode === "note" ? "Internal notes are only for the desk." : "The requester sees this on their tracking link."} Ctrl+Enter sends.{!canned.length && <> No canned replies yet: <a href="/canned" className="text-cx-link hover:underline">write one</a> to reuse.</>}</p>
    </ActionForm>
  );
}
