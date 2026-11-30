import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import type { ClaimType } from "@/lib/flow";
import { PageHeader, Section, Table, td, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveClaimType, seedClaimTypes, saveFlowSettings } from "../actions";

export const metadata = { title: "Claim types and settings" };
export const dynamic = "force-dynamic";

type Setting = { claim_review_above: number | null; claim_max_age_days: number; loan_max_emi_pct: number; loan_benchmark_rate: number | null; default_notice_days: number; notice_recovery_on: string };

function TypeForm({ t }: { t?: ClaimType }) {
  return (
    <ActionForm action={saveClaimType} className="grid gap-3 sm:grid-cols-6" reset={!t}>
      {t && <input type="hidden" name="id" value={t.id} />}
      {!t && <div><label className={labelCls}>Code</label><input name="code" maxLength={20} placeholder="TRAVEL" className={inputCls} /></div>}
      <div className={t ? "sm:col-span-2" : "sm:col-span-2"}><label className={labelCls}>Name</label><input name="name" defaultValue={t?.name} maxLength={80} className={inputCls} /></div>
      <div><label className={labelCls}>Limit per claim</label><input name="limit_per_claim" inputMode="decimal" defaultValue={t?.limit_per_claim ?? ""} className={inputCls} /></div>
      <div><label className={labelCls}>Limit per month</label><input name="limit_per_month" inputMode="decimal" defaultValue={t?.limit_per_month ?? ""} className={inputCls} /></div>
      <div><label className={labelCls}>Limit per year</label><input name="limit_per_year" inputMode="decimal" defaultValue={t?.limit_per_year ?? ""} className={inputCls} /></div>
      <div><label className={labelCls}>Receipt needed above</label><input name="receipt_above" inputMode="decimal" defaultValue={t?.receipt_above ?? 0} className={inputCls} /></div>
      <label className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="needs_receipt" defaultChecked={t ? t.needs_receipt : true} /> Receipt needed</label>
      <label className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="taxable" defaultChecked={t?.taxable} /> Taxable</label>
      {t && <label className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="active" defaultChecked={t.active} /> In use</label>}
      <div className="flex items-end"><Submit className={t ? btnGhost : btnPrimary} pending="Saving">{t ? "Save" : "Add claim type"}</Submit></div>
    </ActionForm>
  );
}

export default async function ClaimSetup() {
  const ctx = await getCtx();
  if (!(ctx.roles.includes("payroll") || ctx.roles.includes("hr_head") || ctx.roles.includes("hr_exec"))) redirect("/claims");
  const db = loose(ctx.db);
  const [{ data: types }, { data: s }] = await Promise.all([db.rpc("claim_types", { p_org: ctx.org.id }), db.rpc("flow_setting_get", { p_org: ctx.org.id })]);
  const list = (types ?? []) as ClaimType[];
  const v = (s ?? {}) as Setting;
  const mayEditSettings = ctx.roles.includes("payroll") || ctx.roles.includes("hr_head");
  return (
    <div className="max-w-[1000px] space-y-5">
      <PageHeader title="Claim types and settings" sub="Limits are checked when the claim is submitted"><Link href="/claims" className="text-[13px] font-medium text-cx-link hover:underline">Claims</Link></PageHeader>
      <Section title="Claim types" desc="A limit left empty means no limit. Taxable types are paid as one-off pay and taxed.">
        {list.length === 0 && (
          <ActionForm action={seedClaimTypes} className="mb-4"><Submit className={btnGhost} pending="Adding">Add the standard types</Submit></ActionForm>
        )}
        <div className="space-y-4">
          {list.map((t) => <div key={t.id} className="border-b border-cx-line pb-4"><p className="mb-2 text-[13px] font-medium text-cx-text">{t.code}</p><TypeForm t={t} /></div>)}
        </div>
        <h3 className="mb-2 mt-5 text-[14px] font-semibold text-cx-text">Add a claim type</h3>
        <TypeForm />
      </Section>
      <Section title="Settings for claims, loans and exits">
        {mayEditSettings ? (
          <ActionForm action={saveFlowSettings} className="grid gap-3 sm:grid-cols-3">
            <div><label className={labelCls}>Second approval by HR above (Rs)</label><input name="claim_review_above" inputMode="decimal" defaultValue={v.claim_review_above ?? ""} className={inputCls} /></div>
            <div><label className={labelCls}>Oldest expense that can be claimed (days)</label><input name="claim_max_age_days" inputMode="numeric" defaultValue={v.claim_max_age_days ?? 90} className={inputCls} /></div>
            <div><label className={labelCls}>Loan instalment at most (% of monthly pay)</label><input name="loan_max_emi_pct" inputMode="decimal" defaultValue={v.loan_max_emi_pct ?? 50} className={inputCls} /></div>
            <div><label className={labelCls}>Interest benchmark for perquisite (% a year)</label><input name="loan_benchmark_rate" inputMode="decimal" defaultValue={v.loan_benchmark_rate ?? ""} className={inputCls} /></div>
            <div><label className={labelCls}>Notice period when none is set (days)</label><input name="default_notice_days" inputMode="numeric" defaultValue={v.default_notice_days ?? 30} className={inputCls} /></div>
            <div><label className={labelCls}>Notice recovery is worked out on</label>
              <select name="notice_recovery_on" defaultValue={v.notice_recovery_on ?? "gross"} className={inputCls}><option value="gross">Gross pay</option><option value="basic_da">Basic and DA</option></select></div>
            <div className="sm:col-span-3"><Submit className={btnPrimary} pending="Saving">Save settings</Submit></div>
          </ActionForm>
        ) : <p className="text-[13.5px] text-cx-muted">Payroll or the HR Head changes these settings.</p>}
      </Section>
    </div>
  );
}
