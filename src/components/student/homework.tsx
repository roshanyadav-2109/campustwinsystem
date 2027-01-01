"use client";
// Homework (Assignments in colleges and universities) for a student and their parent. One row of insights, then one table of all
// the work: what is to be done comes first, soonest first. A row opens the work, the files and the form in the side panel.
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { BarList, Columns, Filter, FilterBar } from "@/ui/parts";
import { ConfirmDialog, FactsTable, FileName, Icon, Insight, InsightRow, SidePanel, StateButton } from "@/ui/kit";
import { submitHomework } from "@/app/dashboard/homework/actions";
import { deleteHomeworkFile } from "@/app/dashboard/homework/file-actions";
import { allowedLine, fileProblem, onKinds, Preview, Progress, uploadFiles, type ClientFilePolicy, type ShownFile } from "@/components/homework/files";
import { acceptFor } from "@/lib/files/kinds";
import { dueIn } from "@/phone/due";
import { SubjectMark } from "@/phone/subject";
import { day, Line, num, Notice, Records, State, useAct } from "./records";
import { StaffName } from "@/ui/student-name";

export type HomeworkItem = {
  id: number; subject: string; title: string; instructions: string; dueDate: string; teacher: string | null; teacherId?: number | null; linkUrl: string | null; maxMarks: number | null; overdue: boolean;
  teacherFiles: ShownFile[]; myFiles: ShownFile[];
  submission: { note: string | null; link_url: string | null; submitted_at: string; is_late: boolean; marks: number | null; remark: string | null; checked_at: string | null } | null;
};
type Status = "todo" | "overdue" | "sent" | "checked";
const NOTE_MAX = 1000, LINK_MAX = 500;
const statusOf = (h: HomeworkItem): Status => (h.submission ? (h.submission.checked_at ? "checked" : "sent") : h.overdue ? "overdue" : "todo");
const safe = (href: string | null | undefined) => (href?.startsWith("https://") ? href : null);
const Out = ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-[3px]">{children}</a>;

export function StudentHomework({ title, higherEd, parent, studentId, family, noClass, items, policy }: {
  title: string; higherEd: boolean; parent: boolean; studentId: number; /** a parent with several children */ family: { id: number; name: string }[]; noClass: boolean; items: HomeworkItem[]; policy: ClientFilePolicy | null;
}) {
  const act = useAct();
  const [open, setOpen] = useState<string | null>(null);
  const [shown, setShown] = useState<ShownFile | null>(null);
  const item = items.find((h) => String(h.id) === open);
  const show = (k: string) => { if (act.pending) return; act.setProblem(null); setOpen(k); };

  const of = (s: Status) => items.filter((h) => statusOf(h) === s);
  const todo = of("todo").sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id - b.id);
  const missed = of("overdue").sort((a, b) => b.dueDate.localeCompare(a.dueDate) || b.id - a.id);
  const sent = of("sent"), checked = of("checked");
  const done = [...sent, ...checked].sort((a, b) => b.submission!.submitted_at.localeCompare(a.submission!.submitted_at));
  const rows = [...todo, ...missed, ...done];
  const maxes = [...new Set(items.map((h) => h.maxMarks).filter((m): m is number => m != null))];
  const outOf = maxes.length === 1 ? maxes[0] : null; // one maximum for all: it goes in the heading
  const subjects = [...new Set(items.map((h) => h.subject))].sort();
  const marked = checked.filter((h) => h.submission!.marks != null && h.maxMarks);
  const average = subjects.map((s) => {
    const l = marked.filter((h) => h.subject === s);
    return { name: s, n: l.length, pct: l.length ? l.reduce((a, h) => a + (Number(h.submission!.marks) / h.maxMarks!) * 100, 0) / l.length : 0 };
  }).filter((a) => a.n > 0).sort((a, b) => a.pct - b.pct);

  const status = (h: HomeworkItem, full?: boolean) => {
    const s = statusOf(h);
    if (s === "checked") return <State kind="ok" word="Checked" full={full} />;
    if (s === "overdue") return <State kind="act" word="Overdue" />;
    if (s === "todo") return <State kind="word" word="To do" />;
    return <State kind="word" word={h.submission!.is_late ? "Submitted late" : "Submitted"} />;
  };
  const one = higherEd ? "assignment" : "homework";

  return (
    <div className="ph-work-first">
      <PageHeader title={title} />
      {family.length > 1 && <FilterBar label="Child"><Filter label="Student" items={family.map((k) => ({ href: `/dashboard/homework?child=${k.id}`, label: k.name, active: k.id === studentId }))} /></FilterBar>}
      {noClass ? <Line>{higherEd ? "No class section this year yet." : "No class this year yet."}</Line> : (
        <>
          {items.length > 0 && (
            <InsightRow className="max-lg:hidden!">
              <Insight title="To do" figure={todo.length}>{todo[0] && <><p>Next, {day(todo[0].dueDate)}</p><p className="truncate" title={todo[0].title}>{todo[0].title}</p></>}</Insight>
              <Insight title="Submitted" figure={sent.length + checked.length} word={`/${items.length}`}>
                <Columns label="Submitted work" values height={76} format={(n) => (Number.isInteger(n) ? String(n) : "")} items={[{ key: "ok", label: "Checked", value: checked.length }, { key: "wait", label: "Waiting", value: sent.length }, { key: "left", label: "Not sent", value: Math.max(0, items.length - sent.length - checked.length) }]} />
              </Insight>
              {average.length > 0 && <Insight title="Average marks"><div className="[&_.ct-bl-row]:min-h-5!"><BarList label="Average marks by subject" max={100} limit={6} items={average.map((a) => ({ key: a.name, label: a.name, value: a.pct, text: `${Math.round(a.pct)}%`, note: `${a.name}: ${Math.round(a.pct)}%, ${a.n} checked` }))} /></div></Insight>}
              {missed.length > 0 && <Insight title="Overdue" bad figure={missed.length}><p>{missed[0].subject}</p><p className="truncate" title={missed[0].title}>{missed[0].title}, {day(missed[0].dueDate)}</p></Insight>}
            </InsightRow>
          )}
          <Records title={title} rows={rows} rowKey={(h) => String(h.id)} name={(h) => `${h.subject}, ${h.title}`} open={open} onOpen={show}
            none={higherEd ? "No assignments yet." : "No homework yet."}
            filters={[
              { key: "status", label: "Status", all: `All ${higherEd ? "assignments" : "homework"}`, options: [{ value: "todo", label: "To do" }, { value: "overdue", label: "Overdue" }, { value: "sent", label: "Submitted" }, { value: "checked", label: "Checked" }], test: (h, v) => statusOf(h) === v },
              ...(subjects.length > 1 ? [{ key: "subject", label: "Subject", all: "All subjects", options: subjects.map((s) => ({ value: s, label: s })), test: (h: HomeworkItem, v: string) => h.subject === v }] : []),
            ]}
            phone={(h) => { const s = statusOf(h), m = h.submission; return {
              title: h.subject, pic: <SubjectMark name={h.subject} />, line: h.title, act: s === "todo" || s === "overdue" ? (parent ? "Open" : "Submit") : "Open",
              mark: s === "checked" && m?.marks != null ? { text: `${num(m.marks)}${h.maxMarks != null ? `/${num(h.maxMarks)}` : ""}`, tone: h.maxMarks && Number(m.marks) / h.maxMarks < 0.33 ? "bad" : "good" } : null,
              chips: [s === "todo" || s === "overdue" ? dueIn(h.dueDate) : s === "checked" ? m?.marks == null && { text: "Checked" } : { text: m!.is_late ? "Submitted late" : "Submitted" }],
            }; }}
            cols={[
              { head: "Due", cell: (h) => day(h.dueDate), width: "15%" },
              { head: "Subject", cell: (h) => h.subject, width: "24%" },
              { head: "Work", cell: (h) => h.title, lead: true },
              { head: outOf ? `Marks /${num(outOf)}` : "Marks", cell: (h) => h.submission?.checked_at && h.submission.marks != null && <><b>{num(h.submission.marks)}</b>{!outOf && h.maxMarks != null && ` of ${num(h.maxMarks)}`}</>, align: "c", width: "15%" },
              { head: "Status", cell: (h) => status(h), align: "c", width: "15%" },
            ]} />
        </>
      )}
      {item && <Work key={item.id} item={item} one={one} parent={parent} higherEd={higherEd} studentId={studentId} policy={policy} status={status(item, true)} act={act} onFile={setShown} onClose={() => { if (!shown && !act.pending) setOpen(null); }} />}
      {shown && <Preview file={shown} onClose={() => setShown(null)} />}
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

// One piece of work: what was set, what was sent, and the form. It can be changed until the teacher has checked it.
function Work({ item, one, parent, higherEd, studentId, policy, status, act, onFile, onClose }: {
  item: HomeworkItem; one: string; parent: boolean; higherEd: boolean; studentId: number; policy: ClientFilePolicy | null; status: React.ReactNode; act: ReturnType<typeof useAct>; onFile: (f: ShownFile) => void; onClose: () => void;
}) {
  const router = useRouter();
  const sub = item.submission, checked = !!sub?.checked_at;
  const [edit, setEdit] = useState(!sub);
  const [note, setNote] = useState(sub?.note ?? "");
  const [link, setLink] = useState(sub?.link_url ?? "");
  const [bad, setBad] = useState<string | null>(null);
  const [off, setOff] = useState<ShownFile | null>(null);
  const [fileBad, setFileBad] = useState<string | null>(null); // the last attempt to attach did not go through
  const [without, setWithout] = useState(false); // asking: hand in without that file?
  const [sending, setSending] = useState<{ name: string; f: number } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const writing = edit && !checked;
  const mine = item.myFiles.filter((f) => !f.removed).length;
  const kinds = policy ? onKinds(policy) : [];
  const canAttach = !!policy?.student_files && kinds.length > 0;
  const words = higherEd ? { ready: "Submit", done: "Submitted" } : { ready: "Mark as done", done: "Done" };

  const send = (anyway = false) => {
    if (fileBad && !anyway) { setWithout(true); return; }
    const l = link.trim();
    if (l && (!l.startsWith("https://") || /\s/.test(l))) { setBad("The link must start with https://"); return; }
    setBad(null); setFileBad(null);
    act.run(() => submitHomework({ homeworkId: item.id, studentId, note: note.trim() || null, linkUrl: l || null }), () => setEdit(false), sub ? "Changes saved" : higherEd ? "Submitted" : "Marked as done");
  };
  const attach = async (list: FileList | null) => {
    const files = [...(list ?? [])];
    if (input.current) input.current.value = "";
    if (!files.length || !policy) return;
    const no = mine + files.length > policy.max_files ? `You can attach up to ${policy.max_files} files here.` : files.map((f) => fileProblem(f, policy)).find(Boolean);
    if (no) { setFileBad(no); return; }
    setFileBad(null); setSending({ name: files[0].name, f: 0 });
    const problem = await uploadFiles(item.id, studentId, files, (name, f) => setSending({ name, f })).catch(() => "The upload failed. Try again.");
    setSending(null);
    if (problem) setFileBad(problem);
    router.refresh();
  };

  const fileRows = (files: ShownFile[], label: string) => files.length > 0 && (
    <ul className="space-y-1.5" aria-label={label}>
      {files.map((f) => (
        <li key={f.id} className="flex min-h-[46px] items-center gap-1 rounded-lg bg-panel pl-3.5 pr-1.5">
          {f.removed ? <span className="min-w-0 flex-1"><span className="line-through">{f.name}</span><span className="block text-[13px]">{f.removed}</span></span> : (
            <>
              <button type="button" className="min-w-0 flex-1 text-left" title={`Open ${f.name}`} onClick={() => onFile(f)}><FileName name={f.name} /></button>
              <a href={`/api/files/homework/${f.id}?download=1`} className="ct-icon-btn" aria-label={`Download ${f.name}`} title="Download"><Icon name="download-simple" size={16} /></a>
              {f.can_remove && writing && <button type="button" className="ct-icon-btn" aria-label={`Remove ${f.name}`} title="Remove" disabled={act.pending} onClick={() => setOff(f)}><Icon name="trash" size={16} /></button>}
            </>
          )}
        </li>
      ))}
    </ul>
  );
  const problem = bad ?? act.problem;

  return (
    <>
      <SidePanel open title={item.title} onClose={onClose} foot={checked ? undefined : writing ? (
        <div className="flex flex-wrap gap-2">
          <StateButton state={act.pending ? "working" : act.problem ? "failed" : "ready"} ready={sub ? "Save changes" : words.ready} working={sub ? "Saving" : "Sending"} done={words.done} disabled={!!sending} onClick={() => send()} />
          {sub && <Button variant="subtle" disabled={act.pending} onClick={() => { setEdit(false); setNote(sub.note ?? ""); setLink(sub.link_url ?? ""); setBad(null); setFileBad(null); }}>Cancel</Button>}
        </div>
      ) : <Button variant="subtle" onClick={() => setEdit(true)}>Change what was sent</Button>}>
        <FactsTable facts={[["Subject", item.subject], ["Due", day(item.dueDate)], [higherEd ? "Faculty" : "Teacher", item.teacher && <StaffName key="t" id={item.teacherId} name={item.teacher} />], ["Status", status], ["Submitted on", sub && `${day(sub.submitted_at)}${sub.is_late ? ", late" : ""}`],
          [checked ? "Marks" : "Maximum marks", checked ? sub!.marks != null && <b>{num(sub!.marks)}{item.maxMarks != null && ` of ${num(item.maxMarks)}`}</b> : num(item.maxMarks)], ["Remark", checked && sub!.remark && <span className="whitespace-pre-line">{sub!.remark}</span>],
          ["Worksheet", safe(item.linkUrl) && <Out href={safe(item.linkUrl)!}>Open worksheet</Out>]]} />
        {item.instructions && <p className="mt-6 whitespace-pre-line break-words">{item.instructions}</p>}
        {item.teacherFiles.length > 0 && <div className="mt-5">{fileRows(item.teacherFiles, `Files with this ${one}`)}</div>}

        {(writing || sub?.note || safe(sub?.link_url) || item.myFiles.length > 0) && <h3 className="mb-3 mt-8 text-[16px] font-semibold">{parent ? "The student's work" : "Your work"}</h3>}
        <div className="space-y-5">
          {fileRows(item.myFiles, "Files sent")}
          {writing ? (
            <>
              {canAttach && (
                <div>
                  <input ref={input} type="file" multiple hidden accept={acceptFor(kinds)} aria-label="Add files" onChange={(e) => attach(e.target.files)} />
                  {sending ? <Progress name={sending.name} f={sending.f} /> : mine < policy!.max_files && <Button variant="subtle" disabled={act.pending} onClick={() => input.current?.click()}><Icon name="upload-simple" size={18} />Add files</Button>}
                  <p className="mt-2 text-[13px]">{allowedLine(policy!)}. Up to {policy!.max_files} files.</p>
                  {fileBad && <p role="alert" className="kc-warn mt-3"><Icon name="warning-circle" size={18} />Not attached. {fileBad}</p>}
                </div>
              )}
              <Field label="Note for the teacher" htmlFor="hw-note"><Textarea id="hw-note" rows={2} value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)} /></Field>
              <Field label="Link to the work" hint="Starts with https://" htmlFor="hw-link"><Input id="hw-link" type="url" inputMode="url" value={link} maxLength={LINK_MAX} onChange={(e) => setLink(e.target.value)} /></Field>
              {!sub && item.overdue && <Line bad>The last day has passed. It will count as late.</Line>}
            </>
          ) : (
            <>
              {sub?.note && <p className="whitespace-pre-line break-words">{sub.note}</p>}
              {safe(sub?.link_url) && <p><Out href={safe(sub?.link_url)!}>Open the link sent</Out></p>}
            </>
          )}
        </div>
        {problem && <p role="alert" className="kc-warn mt-5"><Icon name="warning-circle" size={18} />{problem}</p>}
      </SidePanel>
      <ConfirmDialog open={without} title="Your file was not attached" confirm={`${words.ready} without it`} keep="Go back" onClose={() => setWithout(false)} onConfirm={() => { setWithout(false); send(true); }}>{fileBad}</ConfirmDialog>
      <ConfirmDialog open={!!off} title={`Remove ${off?.name ?? ""}?`} confirm="Remove" onClose={() => setOff(null)} onConfirm={() => { const f = off!; setOff(null); act.run(() => deleteHomeworkFile(f.id), undefined, "File removed"); }} />
    </>
  );
}
