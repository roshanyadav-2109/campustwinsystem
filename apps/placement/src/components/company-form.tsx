import { ActionForm, Submit } from "@/components/action-form";
import { btnPrimary, inputCls, labelCls } from "@/components/ui";
import { COMPANY_SIZE, COMPANY_STATUS, COMPANY_TIER } from "@/lib/drive";
import type { ActionResult } from "@/components/action-form";

export type CompanyRow = { id?: number; name?: string; sector?: string | null; website?: string | null; size?: string | null; hq?: string | null;
  tier?: string; status?: string; notes?: string | null; owner_user?: string | null };

// Company details (new or edit). Blacklisting has its own form (reason, TPO head only), so it is not offered here.
export function CompanyForm({ action, c, people, submit }: {
  action: (p: ActionResult, f: FormData) => Promise<ActionResult>; c?: CompanyRow; people?: { user_id: string; name: string }[]; submit: string;
}) {
  const statuses = Object.entries(COMPANY_STATUS).filter(([k]) => k !== "blacklisted" || c?.status === "blacklisted");
  return (
    <ActionForm action={action} className="grid gap-3 sm:grid-cols-3" reset={!c?.id}>
      {c?.id && <input type="hidden" name="id" value={c.id} />}
      <div className="sm:col-span-2"><label className={labelCls}>Company name</label><input name="name" required maxLength={200} defaultValue={c?.name ?? ""} className={inputCls} /></div>
      <div><label className={labelCls}>Sector</label><input name="sector" maxLength={100} defaultValue={c?.sector ?? ""} className={inputCls} placeholder="IT services" /></div>
      <div><label className={labelCls}>Website</label><input name="website" maxLength={300} defaultValue={c?.website ?? ""} className={inputCls} placeholder="https://" /></div>
      <div><label className={labelCls}>Head office</label><input name="hq" maxLength={150} defaultValue={c?.hq ?? ""} className={inputCls} /></div>
      <div><label className={labelCls}>Size</label>
        <select name="size" defaultValue={c?.size ?? ""} className={inputCls}><option value="">Not known</option>{Object.entries(COMPANY_SIZE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      <div><label className={labelCls}>Tier (suggestion; the placement policy decides)</label>
        <select name="tier" defaultValue={c?.tier ?? "regular"} className={inputCls}>{Object.entries(COMPANY_TIER).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      <div><label className={labelCls}>Status</label>
        <select name="status" defaultValue={c?.status ?? "prospect"} disabled={c?.status === "blacklisted"} className={inputCls}>{statuses.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        {c?.status === "blacklisted" && <input type="hidden" name="status" value="blacklisted" />}</div>
      {people && (
        <div><label className={labelCls}>Owner in the office</label>
          <select name="owner_user" defaultValue={c?.owner_user ?? ""} className={inputCls}><option value="">Nobody</option>{people.map((p) => <option key={p.user_id} value={p.user_id}>{p.name}</option>)}</select></div>
      )}
      <div className="sm:col-span-3"><label className={labelCls}>Notes</label><textarea name="notes" rows={3} maxLength={3000} defaultValue={c?.notes ?? ""} className={inputCls} /></div>
      <div className="sm:col-span-3"><Submit className={btnPrimary}>{submit}</Submit></div>
    </ActionForm>
  );
}
