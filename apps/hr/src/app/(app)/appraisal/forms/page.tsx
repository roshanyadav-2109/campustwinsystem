import Link from "next/link";
import { requireEditor } from "@/lib/editor";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveForm } from "../actions";

export const metadata = { title: "Appraisal forms" };

type Item = { title: string; detail: string | null; weight: number };
const STARTERS: Record<string, { name: string; items: Item[] }> = {
  teaching: { name: "Teaching staff", items: [
    { title: "Teaching", detail: "Classes taken against the plan, lesson material, student feedback", weight: 35 },
    { title: "Student results", detail: "Pass percentage and progress in the subjects taught", weight: 20 },
    { title: "Research and publications", detail: "Papers, books, patents, funded projects, guidance of scholars", weight: 20 },
    { title: "Department and institution work", detail: "Committees, exam duties, mentoring, events", weight: 15 },
    { title: "Professional development", detail: "Development programmes, courses and conferences attended", weight: 10 },
  ] },
  staff: { name: "Non-teaching staff", items: [
    { title: "Quality of work", detail: null, weight: 40 },
    { title: "Finishing work on time", detail: null, weight: 20 },
    { title: "Service to students and staff", detail: null, weight: 20 },
    { title: "Initiative and teamwork", detail: null, weight: 10 },
    { title: "Learning and training", detail: null, weight: 10 },
  ] },
};
const ROWS = 10;

export default async function Forms({ searchParams }: { searchParams: Promise<{ id?: string; start?: string }> }) {
  const ctx = await requireEditor();
  const db = loose(ctx.db);
  const { id, start } = await searchParams;
  const [{ data: forms }, { data: items }] = await Promise.all([
    db.from("appraisal_form").select("id, name").eq("org_id", ctx.org.id).order("name").limit(100),
    db.from("appraisal_form_item").select("form_id, title, detail, weight, sort").eq("org_id", ctx.org.id).order("sort").limit(2000),
  ]);
  const list = (forms ?? []) as { id: number; name: string }[];
  const all = (items ?? []) as (Item & { form_id: number })[];
  const editing = list.find((f) => String(f.id) === id);
  const starter = !editing && start ? STARTERS[start] : undefined;
  const values: Item[] = editing ? all.filter((i) => i.form_id === editing.id) : (starter?.items ?? []);
  const rows = Math.max(ROWS, Math.min(values.length + 2, 20));

  return (
    <div className="max-w-[960px]">
      <PageHeader title="Appraisal forms">
        <Link href="/appraisal" className={btnGhost}>Appraisal</Link>
        <Link href="/appraisal/forms?start=teaching" className={btnGhost}>Start a teaching form</Link>
        <Link href="/appraisal/forms?start=staff" className={btnGhost}>Start a non-teaching form</Link>
      </PageHeader>
      <div className="space-y-4">
        <Section title="Forms" flush>
          {list.length ? (
            <Table head={[{ label: "Form" }, { label: "Items" }, { label: "Total weight" }, { label: "" }]}>
              {list.map((f) => {
                const own = all.filter((i) => i.form_id === f.id);
                return (
                  <tr key={f.id} className="border-t border-cx-line">
                    <td className={td}><span className="font-medium text-cx-text">{f.name}</span></td>
                    <td className={td}>{own.length}</td>
                    <td className={td}>{own.reduce((n, i) => n + Number(i.weight), 0)}</td>
                    <td className={td}><Link href={`/appraisal/forms?id=${f.id}`} className={btnGhost}>Edit</Link></td>
                  </tr>
                );
              })}
            </Table>
          ) : <Empty>No appraisal form yet.</Empty>}
        </Section>

        <Section title={editing ? "Edit form" : "New form"}>
          <ActionForm key={editing?.id ?? start ?? "new"} action={saveForm} className="space-y-3">
            {editing && <input type="hidden" name="id" value={editing.id} />}
            <div className="max-w-[360px]"><label htmlFor="f-n" className={labelCls}>Name</label><input id="f-n" name="name" required maxLength={100} defaultValue={editing?.name ?? starter?.name ?? ""} className={inputCls} /></div>
            <div className="hidden gap-2 sm:grid sm:grid-cols-[1fr_1.4fr_100px]">
              <span className={labelCls}>Item</span><span className={labelCls}>What counts</span><span className={labelCls}>Weight</span>
            </div>
            {Array.from({ length: rows }, (_, i) => (
              <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1.4fr_100px]">
                <input name="item_title" aria-label={`Item ${i + 1}`} maxLength={200} defaultValue={values[i]?.title ?? ""} className={inputCls} />
                <input name="item_detail" aria-label={`What counts for item ${i + 1}`} maxLength={1000} defaultValue={values[i]?.detail ?? ""} className={inputCls} />
                <input name="item_weight" aria-label={`Weight of item ${i + 1}`} type="number" min={0} max={100} step="0.5" defaultValue={values[i]?.weight ?? ""} className={inputCls} />
              </div>
            ))}
            <Submit className={btnPrimary}>Save form</Submit>
          </ActionForm>
        </Section>
      </div>
    </div>
  );
}
