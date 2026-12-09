import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { RequireWhen } from "@/components/require-when";
import { saveTemplate, seedClearance } from "../actions";

export const metadata = { title: "Clearance list" };
export const dynamic = "force-dynamic";

type T = { id: number; department: string; item: string; owner_kind: string; owner_employee_id: number | null; owner: string | null; active: boolean };

function Form({ t, people }: { t?: T; people: { id: number; full_name: string }[] }) {
  return (
    <ActionForm action={saveTemplate} className="grid gap-3 sm:grid-cols-5" reset={!t}>
      {t && <input type="hidden" name="id" value={t.id} />}
      <div><label className={labelCls}>Department</label><input name="department" required defaultValue={t?.department} maxLength={80} className={inputCls} /></div>
      <div className="sm:col-span-2"><label className={labelCls}>What has to be cleared</label><input name="item" required defaultValue={t?.item} maxLength={200} className={inputCls} /></div>
      <div><label className={labelCls}>Signs off</label>
        <select required name="owner_kind" defaultValue={t?.owner_kind ?? "hr"} className={inputCls}><option value="hr">HR</option><option value="manager">Reporting manager</option><option value="person">A named person</option></select></div>
      <RequireWhen field="owner_kind" values={["person"]}><label className={labelCls}>Named person</label>
        <select name="owner" data-req defaultValue={t?.owner_employee_id ?? ""} className={inputCls}><option value="">None</option>{people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select></RequireWhen>
      {t && <label className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="active" defaultChecked={t.active} /> In use</label>}
      <div className="flex items-end"><Submit className={t ? btnGhost : btnPrimary} pending="Saving">{t ? "Save" : "Add"}</Submit></div>
    </ActionForm>
  );
}

export default async function ClearanceSetup() {
  const ctx = await getCtx();
  if (!(ctx.roles.includes("hr_head") || ctx.roles.includes("hr_exec"))) redirect("/exits");
  const db = loose(ctx.db);
  const [{ data: list }, { data: people }] = await Promise.all([
    db.rpc("clearance_templates", { p_org: ctx.org.id }),
    db.from("employee").select("id, full_name").eq("org_id", ctx.org.id).neq("status", "left").order("full_name").limit(1500),
  ]);
  const ts = (list ?? []) as T[];
  const ppl = (people ?? []) as { id: number; full_name: string }[];
  return (
    <div className="max-w-[1000px] space-y-5">
      <PageHeader title="Clearance list"><Link href="/exits" className="text-[13px] font-medium text-cx-link hover:underline">Exits</Link></PageHeader>
      <Section title="Items">
        {ts.length === 0 && <ActionForm action={seedClearance} className="mb-4"><Submit className={btnGhost} pending="Adding">Add the standard list</Submit></ActionForm>}
        <div className="space-y-4">{ts.map((t) => <div key={t.id} className="border-b border-cx-line pb-4"><Form t={t} people={ppl} /></div>)}</div>
        <h3 className="mb-2 mt-5 text-[14px] font-semibold text-cx-text">Add an item</h3>
        <Form people={ppl} />
      </Section>
    </div>
  );
}
