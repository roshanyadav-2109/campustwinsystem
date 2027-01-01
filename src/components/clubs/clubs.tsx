"use client";
// The list of clubs (1147): mine first. The office adds clubs and answers proposals; a college student may propose one.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { addClub, decideProposal, proposeClub } from "@/app/dashboard/clubs/actions";
import { Notice, Records, State, useAct } from "@/components/student/records";
import { Btn, Fld, Input, Note, PageHead, Select, Textarea } from "@/ui/parts";
import { FactsTable, SidePanel } from "@/ui/kit";
import { Teachers } from "./teachers";
import type { ClubList, ClubRow, Proposal } from "./types";
import { StaffName, StudentName } from "@/ui/student-name";

export function Clubs({ list }: { list: ClubList }) {
  const router = useRouter();
  const act = useAct();
  const [open, setOpen] = useState<"add" | "propose" | number | null>(null);
  const [name, setName] = useState("");
  const [about, setAbout] = useState("");
  const [teachers, setTeachers] = useState<number[]>([]);
  const [reason, setReason] = useState("");
  const show = (v: typeof open) => { if (act.pending) return; act.setProblem(null); setName(""); setAbout(""); setTeachers([]); setReason(""); setOpen(v); };
  const done = () => { setOpen(null); setName(""); setAbout(""); setTeachers([]); setReason(""); };
  const isMine = (c: ClubRow) => c.runs || c.state === "member" || !!c.kids;
  const mine = (c: ClubRow): React.ReactNode => {
    if (c.closed) return <State kind="word" word="Closed" />;
    if (c.waiting) return <State kind="act" word={`${c.waiting} to answer`} />;
    if (c.stay) return <State kind="act" word="Stay on?" />;
    if (c.runs) return "In charge";
    if (c.kids) return c.kids.map((k) => (k.title ? `${k.name} (${k.title})` : k.name)).join(", ");
    if (c.state === "member") return <State kind="ok" word={c.title ?? "Member"} full />;
    if (c.state === "asked") return "Asked";
    if (c.open) return "Open to join";
    return "";
  };
  const anyMine = list.clubs.some((c) => mine(c) !== "");
  const someClosed = list.clubs.some((c) => c.closed);
  const proposal = typeof open === "number" ? list.proposals.find((p) => p.id === open) : undefined;
  const stateWord = (p: Proposal) => (p.state === "accepted" ? <State kind="ok" word="Accepted" full /> : p.state === "refused" ? <State kind="act" word="Refused" /> : "Waiting");
  return (
    <div>
      <PageHead title="Clubs">
        {list.can_propose && <Btn onClick={() => show("propose")}>Propose a club</Btn>}
        {list.can_add && <Btn kind="primary" icon="new" onClick={() => show("add")}>Add club</Btn>}
      </PageHead>
      <Records title="Clubs" rows={list.clubs} rowKey={(c) => String(c.id)} name={(c) => c.name} page={30}
        none={list.can_add ? "No clubs yet. Add the first one with Add club." : list.staff ? "No clubs yet. The office adds them." : list.student ? "No club is open to you yet." : "Your child is not in a club yet."}
        onOpen={(k) => router.push(`/dashboard/clubs?club=${k}`)}
        filters={[
          ...(anyMine && list.clubs.some((c) => !isMine(c)) ? [{ key: "m", label: "Show", all: "All clubs", options: [{ value: "mine", label: "My clubs" }], test: isMine }] : []),
          ...(someClosed ? [{ key: "s", label: "Status", all: "Open and closed", start: "open", options: [{ value: "open", label: "Open" }, { value: "closed", label: "Closed" }], test: (c: ClubRow, v: string) => c.closed === (v === "closed") }] : []),
        ]}
        cols={[
          { head: "Club", cell: (c) => c.name, lead: true },
          { head: "Teacher in charge", cell: (c) => <span className="flex flex-col gap-1">{c.teachers.map((t, i) => <StaffName key={i} id={c.teacher_ids?.[i]} name={t} size={24} />)}</span>, width: "22%" },
          { head: "Members", cell: (c) => c.members, width: "10%" },
          { head: "Meets", cell: (c) => <span className="line-clamp-2">{c.meets}</span>, width: "20%" },
          ...(anyMine || list.student ? [{ head: list.student ? "You" : list.staff ? "Yours" : "Your child", cell: mine, width: "18%" }] : []),
        ]} />
      {list.proposals.length > 0 && (
        <Records title={list.can_add ? "Proposed by students" : "Clubs you proposed"} named rows={list.proposals} rowKey={(p) => String(p.id)} name={(p) => p.name} none="" onOpen={(k) => show(Number(k))} open={typeof open === "number" ? String(open) : null}
          cols={[{ head: "Club", cell: (p) => p.name, lead: true }, ...(list.can_add ? [{ head: "Student", cell: (p: Proposal) => p.student && <StudentName id={p.student_id} name={p.student} />, width: "24%" }] : []),
            { head: "Teacher suggested", cell: (p) => p.teacher && <StaffName id={p.teacher_id} name={p.teacher} />, width: "24%" }, { head: "State", cell: stateWord, width: "16%" }]} />
      )}
      <SidePanel open={open === "add" || open === "propose"} title={open === "add" ? "Add club" : "Propose a club"} onClose={() => show(null)}>
        <form noValidate className="flex flex-col gap-4" onSubmit={(e) => {
          e.preventDefault();
          if (open === "add") act.run(() => addClub(name, about, teachers), done);
          else act.run(() => proposeClub(name, about, teachers[0] ?? 0), done);
        }}>
          <Fld label="Name of the club" htmlFor="cl-name"><Input id="cl-name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Fld>
          <Fld label="What do you need it for?" htmlFor="cl-about"><Textarea id="cl-about" rows={4} maxLength={open === "add" ? 3000 : 1000} value={about} onChange={(e) => setAbout(e.target.value)} /></Fld>
          {open === "add" ? <Teachers all={list.teachers ?? []} chosen={teachers} set={setTeachers} /> : (
            <Fld label="Teacher you suggest" htmlFor="cl-suggest"><Select id="cl-suggest" value={teachers[0] ?? ""} onChange={(e) => setTeachers(e.target.value ? [Number(e.target.value)] : [])}>
              <option value="">Choose</option>{(list.teachers ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </Select></Fld>
          )}
          {act.problem && <Note ok={false}>{act.problem}</Note>}
          <div><Btn type="submit" kind="primary" disabled={act.pending}>{open === "add" ? "Add club" : "Send to the office"}</Btn></div>
        </form>
      </SidePanel>
      <SidePanel open={!!proposal} title={proposal?.name ?? ""} onClose={() => show(null)}>
        {proposal && (
          <div className="flex flex-col gap-4">
            <FactsTable facts={[["Student", proposal.student && <StudentName key="s" id={proposal.student_id} name={proposal.student} />], ["Class", proposal.cls], ["For", proposal.purpose], ["Teacher", proposal.teacher && <StaffName key="t" id={proposal.teacher_id} name={proposal.teacher} />], ["State", stateWord(proposal)], ["Reason", proposal.reason]]} />
            {list.can_add && proposal.state === "asked" && (
              <>
                <Fld label="Reason, if you refuse" htmlFor="cl-no"><Textarea id="cl-no" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></Fld>
                {act.problem && <Note ok={false}>{act.problem}</Note>}
                <div className="flex flex-wrap gap-2">
                  <Btn kind="primary" disabled={act.pending} onClick={() => act.run(() => decideProposal(proposal.id, true, ""), done)}>Accept</Btn>
                  <Btn disabled={act.pending || !reason.trim()} onClick={() => act.run(() => decideProposal(proposal.id, false, reason), done)}>Refuse</Btn>
                </div>
              </>
            )}
          </div>
        )}
      </SidePanel>
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}
