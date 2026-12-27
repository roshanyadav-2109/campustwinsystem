"use client";
// What people answered: each question as a graph of its choices, or each person as a row. Without names only the first is there.
import { useEffect, useState } from "react";
import { logDownload } from "@/lib/access-log-client";
import { createClient } from "@/lib/supabase/client";
import { when } from "@/lib/when";
import { Figures } from "@/components/lead/figures";
import { Facts } from "@/components/student/record-list";
import { Records } from "@/components/student/records";
import { sheet } from "@/components/tests/staff";
import { BarList, Btn, Filter, FilterBar, PageHead } from "@/ui/parts";
import { SidePanel } from "@/ui/kit";
import { FigBlock, FigBlocks } from "@/ui/fig-blocks";
import type { OpenForm } from "./types";

type ResQ = { id: number; kind: OpenForm["questions"][number]["kind"]; prompt: string; options: string[]; config: OpenForm["questions"][number]["config"]; answered: number; counts: (number | number[])[] | null; average: number | null; texts: string[] | null };
type Row = { name: string; role: string; section: string | null; child?: string | null; at: string; answers: Record<string, unknown>; total?: number };
export type FormResultsData = { responses: number; hidden?: boolean; by_role: Record<string, number>; questions: ResQ[]; rows: Row[] };
const fetchRows = async (id: number, offset: number, limit: number) => {
  const { data } = await createClient().rpc("form_rows" as never, { p_id: id, p_offset: offset, p_limit: limit } as never);
  return (data ?? []) as unknown as Row[];
};
const WHO: Record<string, string> = { guardian: "Parents", staff: "Staff", student: "Students" };
const one = (r: Row) => (r.role === "guardian" ? `Parent${r.child ? ` of ${r.child}` : ""}` : r.role ? r.role[0].toUpperCase() + r.role.slice(1).replace(/_/g, " ") : "");
const answer = (q: ResQ, v: unknown) => v == null ? "" : q.kind === "single" || q.kind === "dropdown" ? q.options[Number(v)] ?? "" : q.kind === "multi" ? (v as number[]).map((k) => q.options[k]).join("; ")
  : q.kind === "grid" ? (v as (number | null)[]).map((c, r) => `${q.config.rows?.[r]}: ${c == null ? "none" : q.options[c]}`).join("; ") : String(v);

export function FormResults({ formId, title, data, anonymous }: { formId: number; title: string; data: FormResultsData; anonymous: boolean }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState("questions");
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { if (!anonymous) void fetchRows(formId, 0, 100).then(setRows); }, [formId, anonymous]);
  const total = rows[0]?.total ?? rows.length, person = open == null ? null : rows[Number(open)];
  const csv = async () => {
    setBusy(true);
    const all: Row[] = [];
    for (let off = 0; off < 20000; off += 1000) { const page = await fetchRows(formId, off, 1000); all.push(...page); if (page.length < 1000) break; }
    setBusy(false);
    sheet(title, [...(anonymous ? [] : ["Name", "Role", "Child", "Section"]), "Answered at", ...data.questions.map((q) => q.prompt)],
      all.map((r) => [...(anonymous ? [] : [r.name, r.role, r.child ?? "", r.section ?? ""]), when(r.at), ...data.questions.map((q) => answer(q, r.answers[q.id]))]));
    logDownload("Form answers", `${title.replace(/[^\w\- ]+/g, "").trim() || "form"}.csv`, { rows: all.length });
  };
  return (
    <div>
      <PageHead title={title} back={{ href: "/dashboard/forms", label: "Forms" }}>{!anonymous && <Btn icon="download" disabled={!data.responses || busy} onClick={() => void csv()}>{busy ? "Preparing" : "Download"}</Btn>}</PageHead>
      <Figures items={[{ title: "Responses", value: data.responses }, ...Object.entries(data.by_role).slice(0, 3).map(([k, n]) => ({ title: WHO[k] ?? "Students", value: n }))]} />
      <div className="mt-6">
        {!anonymous && data.responses > 0 && <FilterBar label="Answers"><Filter label="Show" value={view} onChange={setView} options={[{ value: "questions", label: "By question" }, { value: "people", label: "By person" }]} /></FilterBar>}
        {anonymous && <p className="mb-4">{data.hidden ? "Names are never shown. The answers show from 5 responses." : "Names are never shown, and written answers are in a shuffled order."}</p>}
        {view === "people" && !anonymous ? (
          <>
            <Records title="Each response" rows={rows} rowKey={(r) => String(rows.indexOf(r))} name={(r) => r.name} none="Loading the responses" page={100} open={open} onOpen={setOpen}
              cols={[{ head: "Name", cell: (r) => r.name, lead: true }, { head: "Role", cell: one, width: "24%" }, { head: "Section", cell: (r) => r.section ?? "", width: "18%" }, { head: "Answered", cell: (r) => when(r.at), width: "20%" }]} />
            {rows.length < total && <div className="more-row"><Btn disabled={busy} onClick={() => { setBusy(true); void fetchRows(formId, rows.length, 200).then((more) => { setRows((x) => [...x, ...more]); setBusy(false); }); }}>Show more, {total - rows.length} left</Btn></div>}
          </>
        ) : <div className="grid items-start gap-4 lg:grid-cols-2">{data.questions.map((q, i) => <Answers key={q.id} q={q} n={i + 1} />)}</div>}
      </div>
      <SidePanel open={!!person} onClose={() => setOpen(null)} title={person?.name ?? ""}>
        {person && <div className="space-y-6"><Facts facts={[["Role", one(person)], ["Section", person.section], ["Answered", when(person.at)]]} />
          <dl className="space-y-4">{data.questions.map((q) => <div key={q.id}><dt className="font-semibold">{q.prompt}</dt><dd className="mt-1 whitespace-pre-wrap">{answer(q, person.answers[q.id]) || "Not answered"}</dd></div>)}</dl></div>}
      </SidePanel>
    </div>
  );
}

function Answers({ q, n }: { q: ResQ; n: number }) {
  const share = (x: number) => `${x} (${q.answered ? Math.round((100 * x) / q.answered) : 0}%)`;
  const bars = q.counts && q.kind !== "grid" ? (q.kind === "scale" ? (q.counts as number[]).map((v, k) => ({ key: String(k), label: String((q.config.min ?? 1) + k), value: Number(v) })) : q.options.map((label, k) => ({ key: String(k), label, value: Number(q.counts![k] ?? 0) }))) : null;
  return (
    <section aria-label={`Question ${n}`} className={`rounded-[8px] bg-panel p-5 ${q.kind === "grid" ? "lg:col-span-2" : ""}`}>
      <h2 className="text-[16px] font-semibold">{n}. {q.prompt}</h2>
      {bars ? (
        <div className="mt-3">
          <FigBlocks>
            <FigBlock label="Answered" value={q.answered} />
            {q.average != null && <FigBlock label="Average" value={q.average} />}
          </FigBlocks>
        </div>
      ) : <p className="mb-4 mt-1 tabular-nums">{q.answered} answered{q.average != null ? `, average ${q.average}` : ""}</p>}
      {bars && <BarList label={q.prompt} items={bars} max={q.answered || 1} format={share} empty="No answers yet" />}
      {q.counts && q.kind === "grid" && <div className="overflow-x-auto"><table className="kc-table w-full"><thead><tr><th><span className="sr-only">Row</span></th>{q.options.map((o, c) => <th key={c} className="text-right">{o}</th>)}</tr></thead>
        <tbody>{(q.counts as number[][]).map((row, r) => <tr key={r}><th scope="row" className="font-normal">{q.config.rows?.[r]}</th>{row.map((x, c) => <td key={c} className="text-right tabular-nums">{x}</td>)}</tr>)}</tbody></table></div>}
      {q.texts && q.texts.length > 0 && <ul className="max-h-72 space-y-2 overflow-y-auto">{q.texts.map((t, k) => <li key={k} className="whitespace-pre-wrap rounded-[8px] bg-white px-4 py-2.5">{t}</li>)}</ul>}
    </section>
  );
}
