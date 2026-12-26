"use client";
// Parents' feedback as the class teacher and the head read it: one table, and the message with its answer at the side.
import { useState, useTransition } from "react";
import { useT } from "@/i18n/provider";
import { respondFeedback } from "@/app/dashboard/feedback/actions";
import { Face, Btn, Fld, Note, Textarea } from "@/ui/parts";
import { Sign } from "@/ui/kit";
import { Facts, Records } from "@/components/student/record-list";
import { Thread } from "@/components/student/thread";

export type FeedbackItem = { id: number; subject: string; body: string; status: string; response: string | null; at: string; student: string; photo: string | null; gender: string | null };

export function FeedbackList({ rows }: { rows: FeedbackItem[] }) {
  const t = useT();
  const state = (f: FeedbackItem) => (f.response ? <span className="kc-word"><Sign kind="ok" size={18} />{t("feedback.responded")}</span> : t(`feedback.${f.status}`));
  return (
    <Records label={t("feedback.title")} none={t("common.noData")}
      filters={rows.length ? [{ key: "show", label: "Show", options: [{ value: "", label: "All" }, { value: "wait", label: "Not answered" }, { value: "done", label: "Answered" }] }] : []}
      columns={[{ label: t("feedback.subject") }, { label: t("common.student"), width: "24%" }, { label: "Sent", width: "16%" }, { label: "Status", width: "16%" }]}
      rows={rows.map((f) => ({
        id: f.id, name: f.subject, tags: { show: f.response ? "done" : "wait" }, cells: [f.subject, f.student ? <span key="p" className="flex items-center gap-3"><Face name={f.student} photo={f.photo} gender={f.gender} size={28} />{f.student}</span> : "", f.at, <span key="s">{state(f)}</span>],
        body: (
          <>
            <Facts facts={[[t("common.student"), f.student], ["Status", state(f)]]} />
            <Thread posts={[{ id: "q", name: "Parent", at: f.at, body: f.body }, ...(f.response ? [{ id: "a", name: "Answer", at: "", body: f.response }] : [])]} />
            {!f.response && <Answer id={f.id} />}
          </>
        ),
      }))} />
  );
}

function Answer({ id }: { id: number }) {
  const t = useT();
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await respondFeedback(id, text); setErr(r.ok ? null : r.error ?? "Not sent. Try again."); }); }}>
      <Fld label={t("feedback.respond")} htmlFor={`fb-${id}`}><Textarea id={`fb-${id}`} required rows={4} value={text} onChange={(e) => setText(e.target.value)} /></Fld>
      <Btn type="submit" kind="primary" disabled={pending || !text.trim()}>{pending ? t("common.saving") : t("common.submit")}</Btn>
      {err && <Note ok={false}>{err}</Note>}
    </form>
  );
}
