import { inputCls, labelCls } from "@/components/ui";

export type Partner = { id: number; name: string; firm: string | null; email: string; phone: string | null; city: string | null; commission_kind: string; commission_value: number;
  commission_on: string; status: string; last_seen_at: string | null; students: number; applied: number; admitted: number; notes?: string | null };

export function PartnerFields({ p }: { p?: Partner }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {p && <input type="hidden" name="id" value={p.id} />}
      <div><label className={labelCls}>Name *</label><input name="name" required defaultValue={p?.name ?? ""} className={inputCls} /></div>
      <div><label className={labelCls}>Firm</label><input name="firm" defaultValue={p?.firm ?? ""} className={inputCls} /></div>
      <div><label className={labelCls}>Email (they sign in with it) *</label><input name="email" type="email" required defaultValue={p?.email ?? ""} className={inputCls} /></div>
      <div><label className={labelCls}>Mobile</label><input name="phone" defaultValue={p?.phone ?? ""} className={inputCls} /></div>
      <div><label className={labelCls}>City</label><input name="city" defaultValue={p?.city ?? ""} className={inputCls} /></div>
      <div><label className={labelCls}>Status</label><select name="status" defaultValue={p?.status ?? "active"} className={inputCls}><option value="active">Active</option><option value="paused">Paused (cannot sign in)</option></select></div>
      <div><label className={labelCls}>Commission</label><select name="commission_kind" defaultValue={p?.commission_kind ?? "flat"} className={inputCls}><option value="flat">Fixed amount per student (Rs)</option><option value="percent">Percent of the seat fee</option></select></div>
      <div><label className={labelCls}>How much</label><input name="commission_value" inputMode="decimal" defaultValue={p?.commission_value ?? 0} className={inputCls} /></div>
      <div><label className={labelCls}>Earned when the student</label><select name="commission_on" defaultValue={p?.commission_on ?? "admitted"} className={inputCls}><option value="admitted">is admitted</option><option value="applied">applies</option></select></div>
    </div>
  );
}
