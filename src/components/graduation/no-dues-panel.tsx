"use client";
// No dues asked for by single students at any time (1110): every request in one table. A row opens at the side with each
// department's answer; a department marks its own there. The certificate comes by itself when all are clear.
import { useState } from "react";
import { onControl } from "@/components/teacher/go-row";
import tb from "@/components/teacher/teacher.module.css";
import { Loading, matches, useDesk, type Act, type Head } from "@/components/graduation/frame";
import { cancelNoDues, checkNoDues, loadNoDues, markNoDues, type NoDuesRow } from "@/app/dashboard/certificates/no-dues-actions";
import { DeptStatus, DownloadNoDues, PURPOSE, purposeWord } from "@/components/certificates/no-dues";
import { day } from "@/components/student/records";
import { Btn, Empty, Face, Filter, FilterBar, Fld, Input, Note, Select } from "@/ui/parts";
import { FactsTable, OpenButton, SidePanel, Sign } from "@/ui/kit";

const HOME: Record<string, string> = { ops: "Eternity Operations", finance: "Eternity Finance", placement: "Eternity Placement" };
const mine = (r: NoDuesRow) => r.state === "open" && r.items.some((i) => i.can && i.status !== "clear");
const left = (r: NoDuesRow) => r.items.filter((i) => i.status !== "clear").map((i) => i.dept).join(", ");

export function NoDuesPanel({ admin, marks, head }: { admin: boolean; marks: boolean; head: Head }) {
  const { data, error, msg, setMsg, pending, act, note } = useDesk(loadNoDues, "nodues");
  const [open, setOpen] = useState<number | null>(null);
  const first = marks ? "mine" : "open";
  const [state, setState] = useState(first), [why, setWhy] = useState(""), [q, setQ] = useState("");
  const rows = data?.rows ?? [];
  const shown = rows.filter((r) => (state === "mine" ? mine(r) : !state || (state === "open") === (r.state === "open")) && (!why || r.purpose === why) && matches(q, r.name, r.admission_no, r.cert?.number));
  const cur = rows.find((r) => r.id === open);
  const show = (id: number | null) => { setMsg(null); setOpen(id); };
  const word = (r: NoDuesRow) => r.state === "done" ? <span className="kc-word"><Sign kind="ok" size={18} />{r.cert?.number ?? "All clear"}</span> : r.state === "cancelled" ? "Cancelled" : `${r.items.length - r.items.filter((i) => i.status !== "clear").length}/${r.items.length} clear`;
  return (
    <>
      {head()}
      {error ? <Note ok={false}>{error}</Note> : !data ? <Loading /> : !rows.length ? <Empty icon="students" title="No requests yet" /> : <>
        <FilterBar clear={state !== first || why || q ? () => { setState(first); setWhy(""); setQ(""); } : undefined}>
          <Filter label="Show" value={state} changed={state !== first} onChange={setState} options={[...(marks ? [{ value: "mine", label: "For me to clear" }] : []), { value: "open", label: "Not finished" }, { value: "done", label: "Finished" }, { value: "", label: "All" }]} />
          <Filter label="For" value={why} changed={!!why} onChange={setWhy} options={[{ value: "", label: "Any reason" }, ...PURPOSE]} />
          <Input type="search" aria-label="Find a student" placeholder="Name or number" className="w-56!" value={q} onChange={(e) => setQ(e.target.value)} />
        </FilterBar>
        {!shown.length ? <Empty icon="students" title={state === "mine" && !q && !why ? "Nothing for you to clear" : "Nobody matches"} /> : (
          <table className={`kc-stick w-full text-left ${tb.table}`}>
            <thead><tr><th>Student</th><th className="max-lg:hidden">Number</th><th className="max-lg:hidden">For</th><th className="max-lg:hidden">Asked</th><th className="max-lg:hidden">Not clear at</th><th>Status</th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
            <tbody>{shown.map((r) => (
              <tr key={r.id} data-row="" onClick={(e) => { if (!onControl(e) && !window.getSelection()?.toString()) show(r.id); }}>
                <th scope="row"><span className="flex items-center gap-3"><Face name={r.name} photo={r.photo} gender={r.gender} official={false} size={28} />{r.name}</span></th><td className="whitespace-nowrap max-lg:hidden">{r.admission_no}</td>
                <td className="max-lg:hidden">{purposeWord(r.purpose)}</td><td className="whitespace-nowrap max-lg:hidden">{day(r.asked)}</td><td className="max-lg:hidden"><span className="line-clamp-2">{r.state === "open" ? left(r) : ""}</span></td>
                <td className="whitespace-nowrap">{word(r)}</td><td className="kc-go"><OpenButton label={`No dues of ${r.name}`} open={open === r.id} onClick={() => show(r.id)} /></td>
              </tr>))}</tbody>
          </table>
        )}
      </>}
      <SidePanel open={!!cur} onClose={() => show(null)} title={cur?.name ?? ""} foot={cur?.state === "open" ? <Btn disabled={pending} onClick={() => act(() => checkNoDues(cur.id))}>Check dues again</Btn> : cur?.state === "done" && cur.cert ? <DownloadNoDues cert={cur.cert} /> : undefined}>
        {cur && <div key={cur.id} className="flex flex-col gap-7">
          <FactsTable facts={[["Number", cur.admission_no], ["For", purposeWord(cur.purpose)], ["Note", cur.note], ["Asked", day(cur.asked)], ["Certificate", cur.cert?.number], ["Given on", cur.cert && day(cur.cert.issued)], ["Why cancelled", cur.cert?.cancelled]]} />
          <table className="kc-table w-full"><thead><tr><th>Department</th><th>Answer</th></tr></thead>
            <tbody>{cur.items.map((i) => <tr key={i.id}><th scope="row">{i.dept}</th><td><DeptStatus i={i} />{i.note && <span className="mt-1 block">{i.note}</span>}{cur.state === "open" && HOME[i.home] && <span className="mt-1 block text-[12px]">Marked in {HOME[i.home]}</span>}</td></tr>)}</tbody></table>
          {cur.state === "open" && cur.items.some((i) => i.can) ? <Mark row={cur} pending={pending} act={act} /> : null}
          {cur.state === "done" && cur.cert?.id && admin ? <Cancel id={cur.cert.id} pending={pending} act={act} /> : null}
          {msg && note}
        </div>}
      </SidePanel>
    </>
  );
}

function Mark({ row, pending, act }: { row: NoDuesRow; pending: boolean; act: Act }) {
  const can = row.items.filter((i) => i.can);
  const [dept, setDept] = useState((can.find((i) => i.status !== "clear") ?? can[0]).id);
  const [amount, setAmount] = useState(""), [text, setText] = useState("");
  const cur = can.find((i) => i.id === dept) ?? can[0];
  const done = () => { setAmount(""); setText(""); };
  return (
    <section className="flex flex-col gap-5">
      <h3 className="text-[15.5px] font-semibold">{can.length > 1 ? "Mark" : `Mark for ${cur.dept}`}</h3>
      {can.length > 1 && <Fld label="Department" htmlFor="nm-d"><Select id="nm-d" value={cur.id} onChange={(e) => setDept(Number(e.target.value))}>{can.map((i) => <option key={i.id} value={i.id}>{i.dept}</option>)}</Select></Fld>}
      <Fld label="Amount due, ₹" htmlFor="nm-a"><Input id="nm-a" inputMode="decimal" className="w-36!" value={amount} onChange={(e) => setAmount(e.target.value)} /></Fld>
      <Fld label="What is due" htmlFor="nm-n"><Input id="nm-n" maxLength={300} placeholder="Lab coat not returned" value={text} onChange={(e) => setText(e.target.value)} /></Fld>
      <div className="flex flex-wrap gap-2">
        <Btn kind="primary" disabled={pending} onClick={() => act(() => markNoDues(cur.id, "clear", "", ""), done)}>Mark clear</Btn>
        <Btn disabled={pending || (!amount.trim() && !text.trim())} onClick={() => act(() => markNoDues(cur.id, "due", amount, text), done)}>Mark due</Btn>
        {cur.manual && <Btn disabled={pending} onClick={() => act(() => markNoDues(cur.id, "automatic", "", ""), done)}>Undo my mark</Btn>}
      </div>
      <p>The certificate is given as soon as every department is clear.</p>
    </section>
  );
}

function Cancel({ id, pending, act }: { id: number; pending: boolean; act: Act }) {
  const [why, setWhy] = useState("");
  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); act(() => cancelNoDues(id, why), () => setWhy("")); }}>
      <Fld label="Reason to cancel this certificate" htmlFor="nc-r"><Input id="nc-r" required minLength={3} maxLength={300} value={why} onChange={(e) => setWhy(e.target.value)} /></Fld>
      <Btn type="submit" kind="danger" className="self-start" disabled={pending || why.trim().length < 3}>Cancel certificate</Btn>
    </form>
  );
}
