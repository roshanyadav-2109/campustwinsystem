"use client";
// Course feedback as a student gives it (0982): a table of teachers for each open window, and the questions in the side panel.
// Once sent, an answer cannot be changed or traced back.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Field, Textarea } from "@/components/ui/field";
import { Note } from "@/ui/parts";
import { Choices, Icon, Sign, StateButton } from "@/ui/kit";
import { FactBlocks, Facts, None, Records } from "@/components/student/record-list";
import { CFB_KIND, fmtWhen, type CfbMine, type CfbMyItem, type CfbMyWindow } from "@/lib/course-feedback-shared";
import { submitFeedback } from "@/app/dashboard/course-feedback/actions";
import { StaffName } from "@/ui/student-name";

const SCALE = ["1 Poor", "2 Fair", "3 Good", "4 Very good", "5 Excellent"].map((label, i) => ({ value: String(i + 1), label }));

function RateTeacher({ w, item }: { w: CfbMyWindow; item: CfbMyItem }) {
  const router = useRouter();
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [comment, setComment] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const left = w.questions.filter((q) => !ratings[q.k]).length;
  if (item.done || msg?.ok) {
    return (
      <>
        <Facts facts={[["Course", `${item.code} ${item.course}`]]} />
        <Note ok>{msg?.text ?? "Thanks for your feedback! It can't be changed now."}</Note>
      </>
    );
  }
  const send = () => start(async () => {
    if (left) { setMsg({ ok: false, text: `Rate every question, ${left} left.` }); return; }
    const r = await submitFeedback({ windowId: w.id, courseId: item.courseId, staffId: item.staffId, ratings, comment });
    setMsg(r.ok ? { ok: true, text: r.message ?? "Thank you." } : { ok: false, text: r.error });
    if (r.ok) router.refresh();
  });
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <p className="text-[14px] text-ink-900">{item.code} {item.course}. Your teacher never sees who wrote what, only totals after the feedback closes.</p>
      {w.questions.map((q, i) => (
        <Field key={q.k} label={<>{i + 1}. {q.prompt}<span className="text-down" aria-hidden> *</span></>}>
          <Choices label={q.prompt} options={SCALE} value={ratings[q.k] ? String(ratings[q.k]) : ""} onChange={(v) => { setMsg(null); setRatings((r) => ({ ...r, [q.k]: Number(v[0]) })); }} />
        </Field>
      ))}
      <Field label="Anything else for this teacher" htmlFor="cf-more" hint="Don't write your name"><Textarea id="cf-more" rows={3} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
      <StateButton type="submit" state={pending ? "working" : "ready"} ready="Send" working="Sending" done="Sent" />
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
    </form>
  );
}

export function StudentCourseFeedback({ mine }: { mine: CfbMine }) {
  if (!mine.windows.length) return <None art="no-forms">No course feedback is open for you now.</None>;
  const several = mine.windows.length > 1;
  return (
    <div className="space-y-9">
      {mine.windows.map((w) => {
        const left = w.items.filter((i) => !i.done).length;
        const items = [...w.items].sort((a, b) => Number(a.done) - Number(b.done));
        return (
          <section key={w.id}>
            {several && <h2 className="t-h2 mb-3 text-ink-900">{CFB_KIND[w.kind]} feedback</h2>}
            <FactBlocks facts={[["Feedback", !several && CFB_KIND[w.kind]], ["Teachers left", left ? `${left}/${w.items.length}` : "All done, thank you"], ["Closes", fmtWhen(w.closesAt)]]} />
            {mine.hallTicketRule && w.kind === "end" && left > 0 && <p className="kc-warn mb-4"><Icon name="warning-circle" size={18} />Your hall ticket opens after you finish this feedback.</p>}
            <Records label={`${CFB_KIND[w.kind]} feedback`} none="No teacher to rate."
              columns={[{ label: "Teacher" }, { label: "Course", width: "48%" }, { label: "Status", width: "16%" }]}
              rows={items.map((i) => ({ id: `${i.courseId}:${i.staffId}`, name: i.teacher, cells: [<StaffName key="t" id={i.staffId} name={i.teacher} />, `${i.code} ${i.course}`, <span key="s" className="kc-word">{i.done ? <><Sign kind="ok" size={18} />Sent</> : <><Icon name="warning-circle" size={18} />To rate</>}</span>], body: <RateTeacher w={w} item={i} /> }))} />
          </section>
        );
      })}
    </div>
  );
}
