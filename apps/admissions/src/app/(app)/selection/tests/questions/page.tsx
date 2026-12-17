import Link from "next/link";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveQuestion } from "../actions";

export const metadata = { title: "Question bank" };
export const dynamic = "force-dynamic";

type Q = { id: number; pool: string; kind: string; prompt: string; options: string[]; answer: unknown; marks: number; negative: number; is_active: boolean };
const KIND: Record<string, string> = { single: "One right option", multi: "Several right options", number: "A number", text: "Written answer (marked by the office)" };

function QFields({ q }: { q?: Q }) {
  const right = Array.isArray(q?.answer) ? (q!.answer as number[]).map((n) => n + 1).join(", ") : "";
  const num = q?.kind === "number" ? (q.answer as { value: number; tol: number }) : null;
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {q && <input type="hidden" name="id" value={q.id} />}
      <div><label className={labelCls}>Pool *</label><input name="pool" required defaultValue={q?.pool ?? ""} placeholder="Maths" className={inputCls} /></div>
      <div><label className={labelCls}>Kind *</label><select name="kind" defaultValue={q?.kind ?? "single"} className={inputCls}>{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <div className="grid grid-cols-2 gap-2">
        <div><label className={labelCls}>Marks</label><input name="marks" inputMode="decimal" defaultValue={q?.marks ?? 1} className={inputCls} /></div>
        <div><label className={labelCls}>Minus if wrong</label><input name="negative" inputMode="decimal" defaultValue={q?.negative ?? 0} className={inputCls} /></div>
      </div>
      <div className="sm:col-span-3"><label className={labelCls}>Question *</label><textarea name="prompt" required rows={2} maxLength={4000} defaultValue={q?.prompt ?? ""} className={inputCls} /></div>
      <div className="sm:col-span-2"><label className={labelCls}>Options, one per line (for option questions)</label><textarea name="options" rows={4} defaultValue={(q?.options ?? []).join("\n")} className={inputCls} /></div>
      <div className="space-y-2">
        <div><label className={labelCls}>Right option number(s)</label><input name="right" defaultValue={right} placeholder="2  or  1, 3" className={inputCls} /></div>
        <div className="grid grid-cols-2 gap-2">
          <div><label className={labelCls}>Right number</label><input name="value" defaultValue={num?.value ?? ""} className={inputCls} /></div>
          <div><label className={labelCls}>Allowed difference</label><input name="tol" defaultValue={num?.tol ?? ""} className={inputCls} /></div>
        </div>
        {q && <label className="flex items-center gap-2 text-[13px] text-cx-text"><select name="is_active" defaultValue={q.is_active ? "on" : "off"} className={inputCls}><option value="on">In use</option><option value="off">Not in use</option></select></label>}
      </div>
    </div>
  );
}

// The question bank (1052), in pools. A test's section draws its questions at random from one pool.
export default async function Questions() {
  const ctx = await requireHead();
  const { data } = await loose(ctx.db).from("question").select("id, pool, kind, prompt, options, answer, marks, negative, is_active").eq("org_id", ctx.org.id).order("pool").order("id").limit(3000);
  const list = (data ?? []) as Q[];
  const pools = [...new Set(list.map((q) => q.pool))];
  return (
    <div className="max-w-[1000px] space-y-4">
      <PageHeader title="Question bank" sub="Questions in pools. A test section picks questions at random from one pool."><Link href="/selection/tests" className={btnGhost}>Online tests</Link></PageHeader>
      <Section title="Add a question"><ActionForm action={saveQuestion} reset className="space-y-3"><QFields /><Submit className={btnPrimary} pending="Adding">Add</Submit></ActionForm></Section>
      {pools.length ? pools.map((p) => (
        <Section key={p} title={p} desc={`${list.filter((q) => q.pool === p && q.is_active).length} in use`} flush>
          <ul className="divide-y divide-cx-line">
            {list.filter((q) => q.pool === p).map((q) => (
              <li key={q.id} className="px-5 py-3">
                <details>
                  <summary className="cursor-pointer text-[13.5px] text-cx-text"><span className={q.is_active ? "" : "text-cx-faint"}>{q.prompt.slice(0, 160)}</span>
                    <span className="ml-2 text-[12px] text-cx-muted">{KIND[q.kind]} · {q.marks} marks{q.negative ? `, minus ${q.negative}` : ""}</span></summary>
                  <ActionForm action={saveQuestion} className="mt-3 space-y-3"><QFields q={q} /><Submit className={btnPrimary}>Save</Submit></ActionForm>
                </details>
              </li>
            ))}
          </ul>
        </Section>
      )) : <Section><Empty>No questions yet.</Empty></Section>}
    </div>
  );
}
