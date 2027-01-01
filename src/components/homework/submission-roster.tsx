"use client";
// The section's roll for one homework: who handed it in, what they sent, and for the teacher the marks and a remark, typed in the
// row and saved one student at a time (Enter saves and goes to the next). A row opens what the student sent.
import { useState } from "react";
import { checkSubmission } from "@/app/dashboard/homework/actions";
import { fmtMarks, fmtStamp, submissionState } from "@/components/homework/shared";
import { FileList, type ShownFile } from "@/components/homework/files";
import { Facts, usePanelOpen } from "@/components/student/record-list";
import { State, useAct } from "@/components/student/records";
import { onControl } from "@/components/teacher/go-row";
import tb from "@/components/teacher/teacher.module.css";
import { Btn, Face, Filter, FilterBar, Input, Note } from "@/ui/parts";
import { OpenButton, SidePanel } from "@/ui/kit";

export type RosterEntry = {
  studentId: number; name: string; photo?: string | null; gender?: string | null; roll: number | null; files: ShownFile[];
  submission: { id: number; note: string | null; link_url: string | null; submitted_at: string; is_late: boolean; marks: number | null; remark: string | null; checked_at: string | null } | null;
};
const safe = (href: string | null | undefined) => (href?.startsWith("https://") ? href : null);
const Sent = ({ e }: { e: RosterEntry }) => {
  const s = submissionState(e.submission);
  return s === "none" ? <State kind="word" word={e.files.some((f) => !f.removed) ? "Files only" : "Not yet"} /> : s === "late" ? <State kind="word" word="Late" /> : <State kind="ok" word="Handed in" />;
};

export function SubmissionRoster({ entries, maxMarks, canCheck }: { entries: RosterEntry[]; maxMarks: number | null; canCheck: boolean }) {
  const [open, setOpen] = usePanelOpen<number>(null);
  const [show, setShow] = useState("");
  const list = entries.filter((e) => !show || (show === "none" ? !e.submission : show === "check" ? e.submission && !e.submission.checked_at : e.submission?.is_late));
  const now = entries.find((e) => e.studentId === open) ?? null, sub = now?.submission;
  return (
    <>
      <FilterBar label="Students filters" clear={show ? () => setShow("") : null}>
        <Filter label="Show" value={show} changed={!!show} onChange={setShow} options={[{ value: "", label: "Everyone" }, { value: "none", label: "Not handed in" }, { value: "check", label: "To be checked" }, { value: "late", label: "Handed in late" }]} />
      </FilterBar>
      <table className={`kc-stick w-full text-left ${tb.table}`}>
        <thead><tr><th className="w-px whitespace-nowrap max-lg:hidden">Roll</th><th>Student</th><th className="max-lg:hidden">Date</th><th className="text-center">Handed in</th>{maxMarks !== null && <th className="lg:w-[150px]">{`Marks /${fmtMarks(maxMarks)}`}</th>}
          <th className="max-lg:hidden">Remark</th>{canCheck && <th className="w-px">Checked</th>}<th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
        <tbody>
          {list.map((e) => <Row key={e.studentId} e={e} maxMarks={maxMarks} canCheck={canCheck} open={open === e.studentId} onOpen={() => setOpen(e.studentId)} />)}
          {list.length === 0 && <tr><td colSpan={8}>Nothing matches this filter.</td></tr>}
        </tbody>
      </table>
      <SidePanel open={!!now} onClose={() => setOpen(null)} title={now?.name ?? ""}>
        {now && <div className="space-y-6">
          <Facts facts={[["Roll", now.roll], ["Handed in", sub ? `${fmtStamp(sub.submitted_at)}${sub.is_late ? ", late" : ""}` : now.files.some((f) => !f.removed) ? "Files added, not marked as done" : "Not yet"],
            ["Marks", sub?.marks != null && maxMarks !== null ? `${fmtMarks(sub.marks)}/${fmtMarks(maxMarks)}` : null], ["Remark", sub?.remark]]} />
          {sub?.note && <p className="whitespace-pre-line break-words">{sub.note}</p>}
          {safe(sub?.link_url) && <a href={safe(sub?.link_url)!} target="_blank" rel="noopener noreferrer" className="font-semibold underline">Open the student&apos;s link</a>}
          <FileList files={now.files} />
        </div>}
      </SidePanel>
    </>
  );
}

function Row({ e, maxMarks, canCheck, open, onOpen }: { e: RosterEntry; maxMarks: number | null; canCheck: boolean; open: boolean; onOpen: () => void }) {
  const sub = e.submission;
  const [marks, setMarks] = useState(sub?.marks != null ? String(sub.marks) : "");
  const [remark, setRemark] = useState(sub?.remark ?? "");
  const [touched, setTouched] = useState(false);
  const { pending, run, problem, setProblem } = useAct();
  const save = () => {
    if (!sub) return;
    const n = Number(marks);
    if (maxMarks !== null && marks.trim() && (!Number.isFinite(n) || n < 0 || n > maxMarks)) { setProblem(`Between 0 and ${fmtMarks(maxMarks)}`); return; }
    run(() => checkSubmission({ submissionId: sub.id, marks: maxMarks !== null && marks.trim() ? marks.trim() : null, remark }), () => setTouched(false));
  };
  const enter = (ev: React.KeyboardEvent<HTMLInputElement>) => {
    if (ev.key !== "Enter") return;
    ev.preventDefault(); save();
    const row = ev.currentTarget.closest("tr"), all = [...document.querySelectorAll<HTMLInputElement>("input[data-hw-check]")];
    all.slice(all.findLastIndex((el) => el.closest("tr") === row) + 1)[0]?.focus();
  };
  const edit = canCheck && !!sub;
  return (
    <tr data-row="" onClick={(ev) => { if (!onControl(ev)) onOpen(); }}>
      <td className="tabular-nums max-lg:hidden">{e.roll ?? ""}</td><th scope="row" className="font-normal"><span className="flex min-w-0 items-center gap-3"><Face name={e.name} photo={e.photo} gender={e.gender} official={false} size={28} /><span className="min-w-0">{e.name}</span></span>{problem && <Note ok={false}>{problem}</Note>}</th>
      <td className="whitespace-nowrap max-lg:hidden">{sub ? fmtStamp(sub.submitted_at) : ""}</td><td className="text-center"><Sent e={e} /></td>
      {maxMarks !== null && <td className="tabular-nums">{edit ? <Input aria-label={`Marks for ${e.name}`} type="number" inputMode="decimal" min={0} max={maxMarks} step="any" className="w-24!" enterKeyHint="next" data-hw-check value={marks}
        onChange={(ev) => { setTouched(true); setMarks(ev.target.value); }} onKeyDown={enter} /> : sub?.marks != null ? fmtMarks(sub.marks) : ""}</td>}
      <td className="max-lg:hidden">{edit ? <Input aria-label={`Remark for ${e.name}`} maxLength={500} enterKeyHint="next" data-hw-check value={remark} onChange={(ev) => { setTouched(true); setRemark(ev.target.value); }} onKeyDown={enter} /> : sub?.remark}</td>
      {canCheck && <td className="whitespace-nowrap">{edit && (sub.checked_at && !touched ? <State kind="ok" word="Checked" /> : <Btn size={28} disabled={pending} onClick={save}>{pending ? "Saving" : "Save"}</Btn>)}</td>}
      <td className="kc-go"><OpenButton label={`Details, ${e.name}`} open={open} onClick={onOpen} /></td>
    </tr>
  );
}
