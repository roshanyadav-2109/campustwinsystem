"use client";
import { useEffect, useRef, useState } from "react";
import { ActionForm, Submit } from "@/components/action-form";
import { inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { saveTemplate, resetTemplate, sendTestTemplate, previewTemplate } from "../../actions";

type T = { key: string; subject: string; heading: string; body: string; button_label: string | null; show_timeline: boolean; enabled: boolean };
const VARS = ["ref", "subject", "requester_name", "institution", "agent_name", "message", "expected_by", "track_url", "reopen_url", "csat_url", "support_email", "reopen_days"];

export function TemplateEditor({ t, label }: { t: T; label: string }) {
  const [v, setV] = useState({ subject: t.subject, heading: t.heading, body: t.body, button_label: t.button_label ?? "", show_timeline: t.show_timeline, enabled: t.enabled });
  const [html, setHtml] = useState("");
  const [err, setErr] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const set = <K extends keyof typeof v>(k: K, x: (typeof v)[K]) => setV((p) => ({ ...p, [k]: x }));

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const f = new FormData();
      f.set("key", t.key); f.set("subject", v.subject); f.set("heading", v.heading); f.set("body", v.body); f.set("button_label", v.button_label);
      if (v.show_timeline) f.set("show_timeline", "on");
      const r = await previewTemplate(f);
      if ("error" in r) setErr(r.error); else { setErr(""); setHtml(r.html); }
    }, 350);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [v, t.key]);

  // hidden copies of the current text for the test button
  const hidden = (
    <>
      <input type="hidden" name="key" value={t.key} /><input type="hidden" name="subject" value={v.subject} /><input type="hidden" name="heading" value={v.heading} />
      <input type="hidden" name="body" value={v.body} /><input type="hidden" name="button_label" value={v.button_label} />
      {v.show_timeline && <input type="hidden" name="show_timeline" value="on" />}
    </>
  );

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div>
        <ActionForm action={saveTemplate} className="grid gap-3">
          <input type="hidden" name="key" value={t.key} />
          <div><label htmlFor="subject" className={labelCls}>Subject (one line)</label><input id="subject" name="subject" required maxLength={200} value={v.subject} onChange={(e) => set("subject", e.target.value)} className={inputCls} /></div>
          <div><label htmlFor="heading" className={labelCls}>Heading</label><input id="heading" name="heading" required maxLength={150} value={v.heading} onChange={(e) => set("heading", e.target.value)} className={inputCls} /></div>
          <div><label htmlFor="body" className={labelCls}>Message (leave a blank line between paragraphs)</label><textarea id="body" name="body" required rows={9} maxLength={4000} value={v.body} onChange={(e) => set("body", e.target.value)} className={inputCls} /></div>
          <div><label htmlFor="button_label" className={labelCls}>Button text (blank for no button)</label><input id="button_label" name="button_label" maxLength={40} value={v.button_label} onChange={(e) => set("button_label", e.target.value)} className={inputCls} /></div>
          <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="show_timeline" checked={v.show_timeline} onChange={(e) => set("show_timeline", e.target.checked)} className="h-4 w-4" /> Show the progress steps</label>
          <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="enabled" checked={v.enabled} onChange={(e) => set("enabled", e.target.checked)} className="h-4 w-4" /> Send this email</label>
          <div><Submit className={btnPrimary} pending="Saving">Save</Submit></div>
        </ActionForm>
        <div className="mt-3 flex flex-wrap gap-2">
          <ActionForm action={sendTestTemplate}>{hidden}<Submit className={btnGhost} pending="Sending">Send a test to me</Submit></ActionForm>
          <ActionForm action={resetTemplate}><input type="hidden" name="key" value={t.key} /><Submit className={btnGhost} pending="Resetting">Back to standard wording</Submit></ActionForm>
        </div>
        <p className="mt-3 text-[12.5px] text-cx-muted">Words you can insert: {VARS.map((x) => `{{${x}}}`).join("  ")}. Nothing else is allowed. Text is always shown as plain text, never as code. A test is sent only when sending is on.</p>
      </div>
      <div>
        <p className="mb-1 text-[12.5px] font-medium text-cx-text-2">Preview: {label}</p>
        {err ? <p role="alert" className="text-[13px] text-cx-bad">{err}</p> : <iframe title="Email preview" sandbox="" srcDoc={html} className="h-[640px] w-full rounded-md border border-cx-line bg-white" />}
      </div>
    </div>
  );
}
