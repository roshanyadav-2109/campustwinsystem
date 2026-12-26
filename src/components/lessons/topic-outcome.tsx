"use client";
// What a student can do after one topic, and the course outcome it serves (1105, colleges and universities).
import { useState } from "react";
import { saveTopicOutcome } from "@/app/dashboard/lessons/actions";
import type { CoOption, TopicOutcome } from "@/components/lessons/lessons";
import { useAct } from "@/components/student/records";
import { Btn, Fld, Note, Select, Textarea } from "@/ui/parts";

export function TopicOutcomeForm({ topicId, now, cos, onDone }: { topicId: number; now?: TopicOutcome; cos: CoOption[]; onDone: () => void }) {
  const [text, setText] = useState(now?.outcome ?? "");
  const [co, setCo] = useState(now?.co_id ? String(now.co_id) : "");
  const { pending, problem, run } = useAct();
  return (
    <form noValidate className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); run(() => saveTopicOutcome(topicId, text, co ? Number(co) : null), onDone); }}>
      <Fld label="After this topic, students can" htmlFor="to-text"><Textarea id="to-text" rows={3} maxLength={400} value={text} onChange={(e) => setText(e.target.value)} /></Fld>
      <Fld label="Course outcome it serves" htmlFor="to-co" hint={cos.length ? undefined : "This course has no course outcomes yet. Add them in Course outcomes."}>
        <Select id="to-co" value={co} disabled={!cos.length} onChange={(e) => setCo(e.target.value)}><option value="">None</option>{cos.map((c) => <option key={c.id} value={c.id}>{c.code} {c.statement}</option>)}</Select>
      </Fld>
      {problem && <Note ok={false}>{problem}</Note>}
      <div><Btn type="submit" kind="primary" disabled={pending}>{pending ? "Saving" : "Save"}</Btn></div>
    </form>
  );
}
