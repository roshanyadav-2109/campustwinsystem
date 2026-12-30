import { Who } from "@/components/who";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, inputBase, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveOptions } from "./actions";

export const metadata = { title: "PF and ESI choices" };
export const dynamic = "force-dynamic";

type Row = {
  employee_id: number; code: string; name: string; status: string; pf_applicable: boolean; esi_applicable: boolean; pt_applicable: boolean; gratuity_applicable: boolean;
  pf_wage_mode: string; vpf_pct: number; eps_member: boolean; lwf_applicable: boolean;
};

const chk = "flex items-center gap-1.5 whitespace-nowrap text-[12.5px] text-cx-text-2";

export default async function StatOptions({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const sp = await searchParams;
  const ctx = await getCtx();
  if (!ctx.roles.some((r) => ["payroll", "hr_head", "accounts"].includes(r))) redirect("/home");
  const edit = ctx.roles.includes("payroll") || ctx.roles.includes("hr_head");
  const { data } = await loose(ctx.db).rpc("stat_options_list", { p_org: ctx.org.id });
  const q = (sp.q ?? "").trim().toLowerCase();
  const rows = ((data ?? []) as Row[]).filter((r) => !q || r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q)).slice(0, 300);

  return (
    <div className="max-w-[1100px] space-y-5">
      <PageHeader title="PF and ESI choices" />
      <form method="get" className="flex gap-2"><input name="q" defaultValue={sp.q ?? ""} placeholder="Name or number" aria-label="Search" className={inputBase} /><button className={btnGhost}>Search</button></form>
      <Section title="People" desc="Changes apply from the next salary." flush>
        {rows.length ? (
          <div className="divide-y divide-cx-line">
            {rows.map((r) => (
              <ActionForm key={r.employee_id} action={saveOptions} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
                <input type="hidden" name="employee" value={r.employee_id} />
                <div className="flex min-w-[180px] flex-1 flex-wrap items-center gap-x-8"><Who id={r.code} name={r.name} small={r.status === "on_notice" && "On notice"} /><span className="text-[13px] text-cx-text-2">{r.code}</span></div>
                <label className={chk}><input type="checkbox" name="pf_applicable" defaultChecked={r.pf_applicable} disabled={!edit} /> PF</label>
                <label className={chk}>
                  <select name="pf_wage_mode" defaultValue={r.pf_wage_mode} disabled={!edit} className={inputBase + " !py-1"} aria-label="PF on"><option value="ceiling">Up to the PF limit</option><option value="actual">On full wages</option></select>
                </label>
                <label className={chk}>VPF % <input name="vpf_pct" inputMode="decimal" defaultValue={r.vpf_pct} disabled={!edit} className={inputBase + " !w-16 !py-1"} aria-label="Voluntary PF percent" /></label>
                <label className={chk}><input type="checkbox" name="eps_member" defaultChecked={r.eps_member} disabled={!edit} /> Pension (EPS)</label>
                <label className={chk}><input type="checkbox" name="esi_applicable" defaultChecked={r.esi_applicable} disabled={!edit} /> ESI</label>
                <label className={chk}><input type="checkbox" name="pt_applicable" defaultChecked={r.pt_applicable} disabled={!edit} /> PT</label>
                <label className={chk}><input type="checkbox" name="lwf_applicable" defaultChecked={r.lwf_applicable} disabled={!edit} /> LWF</label>
                <label className={chk}><input type="checkbox" name="gratuity_applicable" defaultChecked={r.gratuity_applicable} disabled={!edit} /> Gratuity</label>
                {edit && <Submit className={btnGhost} pending="Saving">Save</Submit>}
              </ActionForm>
            ))}
          </div>
        ) : <Empty>Nobody matches. Try another name.</Empty>}
      </Section>
    </div>
  );
}
