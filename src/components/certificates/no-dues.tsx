"use client";
// A college student's no dues requests on the Certificates page (1110): ask, see what each department says, download the certificate.
import { useState } from "react";
import { Btn, Fld, Note, Textarea } from "@/ui/parts";
import { Choices, ConfirmDialog, StateButton } from "@/ui/kit";
import { Facts, PanelButton, Records, useClosePanel } from "@/components/student/record-list";
import { day, money, State, useAct } from "@/components/student/records";
import { askNoDues, checkNoDues, withdrawNoDues, type NoDuesCert } from "@/app/dashboard/certificates/no-dues-actions";
import { downloadNoDues } from "./no-dues-pdf";

export type MyNoDues = { id: number; purpose: string; note: string | null; asked: string; state: "open" | "done" | "withdrawn" | "cancelled"; cert: NoDuesCert | null;
  items: { dept: string; status: "pending" | "clear" | "due"; amount: number | null; note: string | null }[] };
export const PURPOSE = [{ value: "leaving", label: "Leaving" }, { value: "transfer", label: "Transfer" }, { value: "certificate", label: "A certificate" }];
export const purposeWord = (p: string) => PURPOSE.find((x) => x.value === p)?.label ?? p;

export function DeptStatus({ i }: { i: { status: string; amount: number | null } }) {
  return i.status === "clear" ? <State kind="ok" word="Clear" full /> : i.status === "due" ? <State kind="act" word={i.amount ? `${money(i.amount)} due` : "Due"} /> : <State kind="word" word="Waiting" />;
}

export function NoDues({ list }: { list: MyNoDues[] }) {
  const open = list.some((r) => r.state === "open");
  const state = (r: MyNoDues, full?: boolean) => {
    if (r.state === "done") return <State kind="ok" word="Certificate ready" full={full} />;
    if (r.state !== "open") return <State kind="word" word={r.state === "withdrawn" ? "Withdrawn" : "Cancelled"} />;
    const due = r.items.filter((i) => i.status === "due").length;
    return due ? <State kind="act" word={due === 1 ? "1 due" : `${due} dues`} /> : <State kind="word" word="With the departments" />;
  };
  return (
    <Records art="no-requests" label="No dues" title="No dues" none="No requests yet."
      right={!open && <PanelButton label="Ask for no dues" kind="secondary"><AskForm /></PanelButton>}
      columns={[{ label: "For" }, { label: "Asked", width: "18%" }, { label: "Cleared", width: "16%" }, { label: "Number", width: "20%" }, { label: "Status", width: "22%" }]}
      rows={list.map((r) => ({
        id: r.id, name: `No dues, ${purposeWord(r.purpose).toLowerCase()}`,
        cells: [purposeWord(r.purpose), day(r.asked), `${r.items.filter((i) => i.status === "clear").length}/${r.items.length}`, r.cert?.number ?? "", <span key="s">{state(r)}</span>],
        body: (
          <>
            <Facts facts={[["Status", state(r, true)], ["Number", r.cert?.number], ["Given on", r.cert && day(r.cert.issued)], ["Asked", day(r.asked)], ["Your note", r.note], ["Why cancelled", r.cert?.cancelled],
              ["Check", r.cert && <a key="v" href={`/verify/${r.cert.token}`} className="underline underline-offset-3">See that it is genuine</a>]]} />
            {r.state !== "withdrawn" && (
              <table className="kc-table w-full"><thead><tr><th>Department</th><th>Answer</th></tr></thead>
                <tbody>{r.items.map((i) => <tr key={i.dept}><th scope="row">{i.dept}</th><td><DeptStatus i={i} />{i.note && i.status !== "clear" && <span className="mt-1 block">{i.note}</span>}</td></tr>)}</tbody></table>
            )}
          </>
        ),
        foot: r.state === "open" ? <OpenFoot id={r.id} /> : r.state === "done" && r.cert ? <DownloadNoDues cert={r.cert} /> : undefined,
      }))} />
  );
}

export function DownloadNoDues({ cert }: { cert: NoDuesCert }) {
  const act = useAct();
  return <div className="space-y-2"><Btn kind="primary" icon="download-simple" disabled={act.pending} onClick={() => act.make(() => downloadNoDues(cert))}>{act.pending ? "Making it" : "Download"}</Btn>{act.problem && <Note ok={false}>{act.problem}</Note>}</div>;
}

function OpenFoot({ id }: { id: number }) {
  const act = useAct();
  const close = useClosePanel();
  const [asking, setAsking] = useState(false);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Btn disabled={act.pending} onClick={() => act.run(() => checkNoDues(id))}>{act.pending ? "Checking" : "Check my dues again"}</Btn>
        <Btn kind="danger" icon="trash" disabled={act.pending} onClick={() => setAsking(true)}>Withdraw the request</Btn>
      </div>
      {act.problem && !asking && <Note ok={false}>{act.problem}</Note>}
      {act.said?.ok && <Note ok>{act.said.text}</Note>}
      <ConfirmDialog open={asking} title="Withdraw this request?" confirm="Withdraw" busy={act.pending} error={act.problem} onClose={() => setAsking(false)}
        onConfirm={() => act.run(() => withdrawNoDues(id), () => { setAsking(false); close(); })} />
    </div>
  );
}

function AskForm() {
  const act = useAct();
  const close = useClosePanel();
  const [purpose, setPurpose] = useState("");
  const [note, setNote] = useState("");
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (purpose && !act.pending) act.run(() => askNoDues(purpose, note), close); }}>
      <Fld label="What you need it for"><Choices label="What you need it for" required options={PURPOSE} value={purpose} onChange={(v) => setPurpose(v[0])} /></Fld>
      <Fld label="Note" htmlFor="nd-note"><Textarea id="nd-note" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Fld>
      <StateButton type="submit" state={act.pending ? "working" : act.problem ? "failed" : "ready"} ready="Send to the departments" working="Sending" done="Sent" disabled={!purpose} />
      {act.problem && <Note ok={false}>{act.problem}</Note>}
    </form>
  );
}
