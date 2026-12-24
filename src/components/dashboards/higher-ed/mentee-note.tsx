"use client";
// The next counselling note about a mentee, in the side panel of the mentee's row.
import { useState } from "react";
import { addMenteeNote } from "@/components/dashboards/higher-ed/actions";
import { Notice, useAct } from "@/components/student/records";
import { Btn, Fld, Textarea } from "@/ui/parts";

export function MenteeNote({ studentId }: { studentId: number }) {
  const [text, setText] = useState("");
  const { pending, run, problem, said, hush } = useAct();
  const id = `mentee-note-${studentId}`;
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(() => addMenteeNote(studentId, text), () => setText(""), "Note saved."); }}>
      <Fld label="What you discussed" htmlFor={id} error={problem}><Textarea id={id} required maxLength={1000} rows={4} value={text} onChange={(e) => setText(e.target.value)} /></Fld>
      <Btn type="submit" kind="primary" disabled={pending || !text.trim()}>{pending ? "Saving" : "Save note"}</Btn>
      <Notice said={said} onClose={hush} />
    </form>
  );
}
