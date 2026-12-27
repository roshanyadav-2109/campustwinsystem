import Link from "next/link";
import { requireStaff } from "@/lib/context";
import { loose } from "@/lib/loose";
import { Q_KIND } from "@/lib/tests";
import { PageHeader, Section, Empty, Status, Table, td, inputBase, inputCls, labelCls, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveQuestion } from "../actions";
import { QuestionImport } from "@/components/import/list-import";
import { DetailsForm } from "@/components/import/details-form";
import { ReceivedButton } from "@/components/import/received-button";

export const metadata = { title: "Question bank" };
export const dynamic = "force-dynamic";

type Q = { id: number; topic: string; kind: string; body: string; options: string[]; marks: number; difficulty: string; active: boolean };
type Full = Q & { answer: number[] | { value: number; tolerance?: number }; explanation: string | null };

function QuestionForm({ q }: { q?: Full }) {
  const opts = q?.options ?? [];
  const right = Array.isArray(q?.answer) ? q!.answer as number[] : [];
  const num = !Array.isArray(q?.answer) && q?.answer ? q.answer as { value: number; tolerance?: number } : null;
  return (
    <ActionForm action={saveQuestion} reset={!q} className="grid gap-3 md:grid-cols-4">
      {q && <input type="hidden" name="id" value={q.id} />}
      <div><label htmlFor="qt" className={labelCls}>Topic</label><input id="qt" name="topic" required maxLength={60} defaultValue={q?.topic} placeholder="Quant" className={inputCls} /></div>
      <div><label htmlFor="qk" className={labelCls}>Type</label><select id="qk" name="kind" defaultValue={q?.kind ?? "single"} className={inputCls}>{Object.entries(Q_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      <div><label htmlFor="qm" className={labelCls}>Marks</label><input id="qm" name="marks" type="number" step="0.5" min={0.5} max={100} defaultValue={q?.marks ?? 1} className={inputCls} /></div>
      <div><label htmlFor="qd" className={labelCls}>Difficulty</label><select id="qd" name="difficulty" defaultValue={q?.difficulty ?? "medium"} className={inputCls}><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select></div>
      <div className="md:col-span-4"><label htmlFor="qb" className={labelCls}>Question</label><textarea id="qb" name="body" required rows={3} maxLength={4000} defaultValue={q?.body} className={inputCls} /></div>
      <fieldset className="md:col-span-4"><legend className={labelCls}>Options (for one or several right options; tick the right ones)</legend>
        <div className="grid gap-2 md:grid-cols-2">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <label key={i} className="flex items-center gap-2"><input type="checkbox" name="right" value={i - 1} defaultChecked={right.includes(i - 1) && q?.kind !== "true_false"} aria-label={`Option ${i} is right`} />
              <input name={`opt${i}`} maxLength={500} defaultValue={q?.kind === "true_false" ? "" : opts[i - 1] ?? ""} placeholder={`Option ${i}`} className={inputBase + " flex-1"} /></label>
          ))}
        </div></fieldset>
      <div><label htmlFor="qtf" className={labelCls}>True or false: the answer</label><select id="qtf" name="tf" defaultValue={q?.kind === "true_false" && right[0] === 1 ? "false" : "true"} className={inputCls}><option value="true">True</option><option value="false">False</option></select></div>
      <div><label htmlFor="qv" className={labelCls}>Number: the answer</label><input id="qv" name="value" type="number" step="any" defaultValue={num?.value ?? ""} className={inputCls} /></div>
      <div><label htmlFor="qo" className={labelCls}>Number: allowed difference</label><input id="qo" name="tolerance" type="number" step="any" min={0} defaultValue={num?.tolerance ?? 0} className={inputCls} /></div>
      {q && <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" name="active" value="1" defaultChecked={q.active} />In use</label>}
      <div className="md:col-span-4"><label htmlFor="qe" className={labelCls}>Explanation (shown with the answers after the test closes)</label><textarea id="qe" name="explanation" rows={2} maxLength={2000} defaultValue={q?.explanation ?? ""} className={inputCls} /></div>
      <div><Submit className={btnPrimary}>{q ? "Save question" : "Add question"}</Submit></div>
    </ActionForm>
  );
}

export default async function QuestionBank({ searchParams }: { searchParams: Promise<{ topic?: string; edit?: string }> }) {
  const c = await requireStaff();
  const sp = await searchParams;
  const L = loose(c.db);
  const topic = (sp.topic ?? "").slice(0, 60);
  let q = L.from("question_bank").select("id, topic, kind, body, options, marks, difficulty, active").eq("org_id", c.org.id).order("topic").order("id").limit(300);
  if (topic) q = q.eq("topic", topic);
  const editId = Number(sp.edit);
  const [list, edit] = await Promise.all([q, Number.isInteger(editId) && editId > 0 ? L.rpc("qb_get", { p_org: c.org.id, p_id: editId }) : Promise.resolve({ data: null })]);
  const [{ data: map }, { data: files }, { data: kept }] = await Promise.all([
    L.from("import_map").select("heading, target").eq("org_id", c.org.id).eq("kind", "questions"),
    L.from("kept_file").select("id, file_name").eq("org_id", c.org.id).eq("kind", "questions").order("id", { ascending: false }).limit(5),
    edit.data ? L.from("question_detail").select("id, heading, value").eq("org_id", c.org.id).eq("question_id", editId).order("id") : Promise.resolve({ data: null }),
  ]);
  const remembered = Object.fromEntries(((map ?? []) as { heading: string; target: string }[]).map((m) => [m.heading, m.target]));
  const rows = (list.data ?? []) as Q[];
  const full = edit.data as Full | null;
  return (
    <div className="space-y-4">
      <PageHeader title="Question bank" sub="Questions for mock tests. Answers stay in the database; students see them only after a test closes, if you allow it." />
      {full && <Section title="Edit question"><QuestionForm q={full} /></Section>}
      {full && !!kept?.length && <DetailsForm key={full.id} question record={editId} rows={kept} canEdit={!c.readOnly} />}
      <Section title={`Questions (${rows.length}${rows.length === 300 ? "+" : ""})`} flush right={
        <form className="flex gap-2"><input name="topic" defaultValue={topic} placeholder="Topic" className={inputBase + " w-36"} /><button className={btnGhost}>Show</button></form>}>
        {rows.length ? (
          <Table head={[{ label: "Question" }, { label: "Topic" }, { label: "Type" }, { label: "Marks", right: true }, { label: "" }]}>
            {rows.map((r) => (
              <tr key={r.id}><td className={td}>{r.body.slice(0, 160)}{!r.active && <> <Status tone="off">not in use</Status></>}</td><td className={td}>{r.topic}</td><td className={td}>{Q_KIND[r.kind] ?? r.kind}</td>
                <td className={td + " text-right"}>{r.marks}</td><td className={td}><Link href={`/office/tests/questions?edit=${r.id}`} className={linkCls}>Edit</Link></td></tr>
            ))}
          </Table>
        ) : <Empty>No questions yet.</Empty>}
      </Section>
      <Section title="Add a question"><QuestionForm /></Section>
      <Section title="Import from a spreadsheet" desc="Type: single, multi, numeric or true_false. Answer: option numbers such as 2 or 1;3, the number, or true/false.">
        <QuestionImport remembered={remembered} />
        {((files ?? []) as { id: number; file_name: string | null }[]).map((f) => (
          <div key={f.id} className="mt-3 flex flex-wrap items-center gap-2 text-[13.5px]"><span className="mr-2 text-cx-text">{f.file_name ?? "File"}</span><ReceivedButton file={f.id} /><ReceivedButton file={f.id} notes /></div>
        ))}
      </Section>
    </div>
  );
}
