import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, Chip, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { Panel } from "@/components/panel";
import { saveQuestion } from "../actions";
import { onPhone } from "@/phone/on-phone";
import { PhoneQuestions } from "@/phone/selection/questions";

export const metadata = { title: "Question bank" };
export const dynamic = "force-dynamic";

type Q = { id: number; pool: string; kind: string; prompt: string; options: string[]; answer: unknown; marks: number; negative: number; is_active: boolean };
const KIND: Record<string, string> = { single: "One right option", multi: "Several right options", number: "A number", text: "Written answer" };
const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;

function QFields({ q }: { q?: Q }) {
  const right = Array.isArray(q?.answer) ? (q!.answer as number[]).map((n) => n + 1).join(", ") : "";
  const num = q?.kind === "number" ? (q.answer as { value: number; tol: number }) : null;
  return (
    <div className="grid grid-cols-2 gap-3">
      {q && <input type="hidden" name="id" value={q.id} />}
      <label><span className={labelCls}>Pool<Req /></span><input name="pool" required defaultValue={q?.pool ?? ""} placeholder="Maths" className={inputCls} /></label>
      <label><span className={labelCls}>Kind<Req /></span><select name="kind" defaultValue={q?.kind ?? "single"} className={inputCls}>{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label className="col-span-2"><span className={labelCls}>Question<Req /></span><textarea name="prompt" required rows={3} maxLength={4000} defaultValue={q?.prompt ?? ""} className={inputCls} /></label>
      <label className="col-span-2"><span className={labelCls}>Options, one per line</span><textarea name="options" rows={4} defaultValue={(q?.options ?? []).join("\n")} className={inputCls} /></label>
      <label className="col-span-2"><span className={labelCls}>Right option number</span><input name="right" defaultValue={right} placeholder="2  or  1, 3" className={inputCls} /></label>
      <label><span className={labelCls}>Right number</span><input name="value" defaultValue={num?.value ?? ""} className={inputCls} /></label>
      <label><span className={labelCls}>Allowed difference</span><input name="tol" defaultValue={num?.tol ?? ""} className={inputCls} /></label>
      <label><span className={labelCls}>Marks</span><input name="marks" inputMode="decimal" defaultValue={q?.marks ?? 1} className={inputCls} /></label>
      <label><span className={labelCls}>Minus if wrong</span><input name="negative" inputMode="decimal" defaultValue={q?.negative ?? 0} className={inputCls} /></label>
      {q && <label className="col-span-2"><span className={labelCls}>Use</span><select name="is_active" defaultValue={q.is_active ? "on" : "off"} className={inputCls}><option value="on">In use</option><option value="off">Not in use</option></select></label>}
    </div>
  );
}

// The question bank (1052), in pools. A test's section draws its questions at random from one pool.
export default async function Questions() {
  const ctx = await requireHead();
  const { data } = await loose(ctx.db).from("question").select("id, pool, kind, prompt, options, answer, marks, negative, is_active").eq("org_id", ctx.org.id).order("pool").order("id").limit(3000);
  const list = (data ?? []) as Q[];
  const pools = [...new Set(list.map((q) => q.pool))];
  const edit = (q: Q) => <Panel button="Edit" title="Edit question" className={btnGhost} wide><ActionForm action={saveQuestion} className="space-y-3"><QFields q={q} /><Submit className={btnPrimary}>Save</Submit></ActionForm></Panel>;
  const phone = await onPhone();
  return (
    <div>
      <PageHeader title="Question bank" back={{ href: "/selection/tests", label: "Online tests" }}>
        <Panel button="Add question" title="Add a question" className={btnPrimary} wide><ActionForm action={saveQuestion} reset className="space-y-3"><QFields /><Submit className={btnPrimary} pending="Adding">Add question</Submit></ActionForm></Panel>
      </PageHeader>
      {phone ? <PhoneQuestions pools={pools} list={list} kind={KIND} edit={edit} /> : <div className="space-y-4">
        {pools.length ? pools.map((p) => (
          <Section key={p} title={p} right={<Chip tone="info">{list.filter((q) => q.pool === p && q.is_active).length} in use</Chip>} flush>
            <ul className="divide-y divide-cx-line">
              {list.filter((q) => q.pool === p).map((q) => (
                <li key={q.id} className="flex items-center gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <p className={`line-clamp-2 text-[13.5px] ${q.is_active ? "text-cx-text" : "text-cx-faint"}`}>{q.prompt}</p>
                    <p className="text-[12.5px] text-cx-muted">{KIND[q.kind]}{!q.is_active && ", not in use"}</p>
                  </div>
                  <span className="flex shrink-0 gap-2 text-[13px] font-semibold tabular-nums"><span className="text-[#0f7f50]">+{q.marks}</span>{Number(q.negative) > 0 && <span className="text-cx-bad">-{q.negative}</span>}</span>
                  {edit(q)}
                </li>
              ))}
            </ul>
          </Section>
        )) : <Section><Empty>No questions yet</Empty></Section>}
      </div>}
    </div>
  );
}
