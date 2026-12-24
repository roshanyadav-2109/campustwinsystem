"use client";
// For the account's main admin (0930): what is closed (restore it, download its records), and closing a campus or the whole account.
import { useState } from "react";
import { Btn } from "@/ui/parts";
import { ConfirmDialog, StateButton } from "@/ui/kit";
import { Field, Input, Select } from "@/components/ui/field";
import { FactBlocks, Records } from "@/components/student/record-list";
import { day, Notice, useAct } from "@/components/student/records";
import { FormGroup, Problem, Whole } from "@/components/settings/kit";
import { closeMine, restoreMine, type ClosureMine, type ExportTable } from "./actions";

type Act = ReturnType<typeof useAct>;
type Closure = ClosureMine["closures"][number];
type Answer = { ok: true; text: string } | { ok: false; error: string };
const say = (p: Promise<Answer>) => p.then((r) => (r.ok ? { ok: true, message: r.text } : r));
const AREA: Record<string, string> = {
  students: "Students", staff: "Staff", fees: "Fees and receipts", results: "Results", attendance: "Attendance",
  finance: "Finance books", hr: "HR and payroll", other: "Everything else",
};
const ORDER = ["students", "staff", "fees", "results", "attendance", "finance", "hr", "other"];

export function ClosePanel({ mine, exports }: { mine: ClosureMine[]; exports: Record<number, ExportTable[]> }) {
  const act = useAct();
  return (
    <div className="grid gap-12">
      {mine.map((a) => (
        <div key={a.account_id} className="grid gap-12">
          {a.closures.map((c) => <Closed key={c.id} c={c} tables={exports[c.id] ?? []} act={act} />)}
          {a.account_status === "active" && <CloseForm a={a} act={act} />}
        </div>
      ))}
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

function Closed({ c, tables, act }: { c: Closure; tables: ExportTable[]; act: Act }) {
  const [asking, setAsking] = useState(false);
  const file = (t: ExportTable, format: string) => `/dashboard/settings/close-institution/export?closure=${c.id}&tbl=${encodeURIComponent(t.tbl)}&format=${format}`;
  const areas = ORDER.filter((ar) => tables.some((t) => t.area === ar));
  return (
    <section aria-label={c.label}>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h2 className="t-h2 mr-auto text-ink-900">{c.label}</h2>
        {c.status === "closed" && <Btn kind="primary" disabled={act.pending} onClick={() => { act.setProblem(null); setAsking(true); }}>Restore</Btn>}
      </div>
      <FactBlocks facts={[["Now", c.status_text], ["What was closed", c.kind === "account" ? "The whole account" : "One campus"], ["Closed on", day(c.closed_at)], ["Can be restored until", c.status === "closed" ? day(c.archive_after) : null], ["Reason", c.reason]]} />
      {c.status === "closed" && (
        <>
          <p className="mb-6 mt-4">After that its records move to our archive. Ask us if you need them back.</p>
          <Records label={`Records of ${c.label}`} title="Download everything" search="Records" none="There are no records to download."
            filters={areas.length > 1 ? [{ key: "area", label: "About", options: [{ value: "", label: "Everything" }, ...areas.map((v) => ({ value: v, label: AREA[v] }))] }] : []}
            columns={[{ label: "Records", width: "40%" }, { label: "About" }, { label: "Rows", align: "right" }, { label: "Download", align: "right" }]}
            rows={areas.flatMap((ar) => tables.filter((t) => t.area === ar).map((t) => ({
              id: t.tbl, name: t.tbl, find: t.tbl, tags: { area: ar },
              cells: [t.tbl, AREA[ar], Number(t.rows).toLocaleString("en-IN"), <span key="d" className="inline-flex gap-4"><a className="underline underline-offset-2" aria-label={`${t.tbl} as CSV, for Excel`} href={file(t, "csv")}>Excel (CSV)</a><a className="underline underline-offset-2" aria-label={`${t.tbl} as JSON`} href={file(t, "json")}>JSON</a></span>],
            })))} />
        </>
      )}
      <ConfirmDialog open={asking} onClose={() => { act.setProblem(null); setAsking(false); }} title={`Restore ${c.label}?`} confirm="Restore" keep="Not now" busy={act.pending} error={act.problem} onConfirm={() => act.run(() => say(restoreMine(c.id)), () => setAsking(false))}>Everyone can sign in again.</ConfirmDialog>
    </section>
  );
}

// Closing asks for three things in order: what, why, and its name typed out. The button stays off until all three are right.
function CloseForm({ a, act }: { a: ClosureMine; act: Act }) {
  const [choice, setChoice] = useState("");
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const open = a.campuses.filter((c) => c.status === "active" || c.status === "suspended");
  const kind: "campus" | "account" = choice === "account" ? "account" : "campus";
  const campus = a.campuses.find((c) => String(c.id) === choice);
  const name = kind === "account" ? a.account : campus?.name ?? "";
  const anySchool = a.campuses[0]?.id ?? 0;
  const id = a.account_id;
  return (
    <section aria-label={`Close ${a.account}`}>
      <form onSubmit={(e) => { e.preventDefault(); if (!act.pending) act.run(() => say(closeMine(kind, kind === "campus" ? campus?.id ?? 0 : anySchool, reason, typed)), () => { setReason(""); setTyped(""); }); }}>
        <FormGroup title="What happens"><Whole><p>Closing is for an institution that is leaving CampusTwin. Nobody can sign in any more, and its records can no longer be changed. For the grace period you can still restore it and download everything. Nothing is deleted.</p></Whole></FormGroup>
        <FormGroup title={`Close ${a.account}`}>
          <Whole><Field label="What to close" htmlFor={`cl-what-${id}`}>
            <Select id={`cl-what-${id}`} required value={choice} onChange={(e) => { setChoice(e.target.value); setTyped(""); }}>
              <option value="">Choose</option>
              {open.map((c) => <option key={c.id} value={String(c.id)}>{c.name} (this campus only)</option>)}
              <option value="account">The whole account: every campus and product</option>
            </Select>
          </Field></Whole>
          <Whole><Field label="Reason" htmlFor={`cl-why-${id}`}><Input id={`cl-why-${id}`} required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field></Whole>
          {name && <Whole><Field label={`Type ${name} to confirm`} htmlFor={`cl-ok-${id}`}><Input id={`cl-ok-${id}`} required autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} /></Field></Whole>}
          <Whole>
            <Problem act={act} className="mb-3" />
            <StateButton type="submit" state={act.pending ? "working" : "ready"} ready={name ? `Close ${name}` : "Close"} working="Closing" done="Closed" disabled={!name || typed.trim().toLowerCase() !== name.toLowerCase() || reason.trim().length < 3} />
          </Whole>
        </FormGroup>
      </form>
    </section>
  );
}
