import { inputCls, labelCls } from "@/components/ui";

export type Partner = { id: number; name: string; firm: string | null; email: string; phone: string | null; city: string | null; commission_kind: string; commission_value: number;
  commission_on: string; status: string; last_seen_at: string | null; students: number; applied: number; admitted: number; notes?: string | null };

const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;
function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="border-t border-cx-line pt-4 first:border-0 first:pt-0"><h3 className="mb-3 text-[14px] font-semibold text-cx-text">{title}</h3><div className="grid gap-x-3 gap-y-3.5 sm:grid-cols-2">{children}</div></div>;
}

export function PartnerFields({ p }: { p?: Partner }) {
  return (
    <div className="space-y-4">
      {p && <input type="hidden" name="id" value={p.id} />}
      <Group title="Partner">
        <div><label htmlFor="pt-name" className={labelCls}>Name<Req /></label><input id="pt-name" name="name" required defaultValue={p?.name ?? ""} className={inputCls} /></div>
        <div><label htmlFor="pt-firm" className={labelCls}>Firm</label><input id="pt-firm" name="firm" defaultValue={p?.firm ?? ""} className={inputCls} /></div>
        <div className="sm:col-span-2"><label htmlFor="pt-email" className={labelCls}>Sign-in email<Req /></label><input id="pt-email" name="email" type="email" required defaultValue={p?.email ?? ""} className={inputCls} /></div>
        <div><label htmlFor="pt-phone" className={labelCls}>Mobile</label><input id="pt-phone" name="phone" defaultValue={p?.phone ?? ""} className={inputCls} /></div>
        <div><label htmlFor="pt-city" className={labelCls}>City</label><input id="pt-city" name="city" defaultValue={p?.city ?? ""} className={inputCls} /></div>
        <div className="sm:col-span-2"><label htmlFor="pt-status" className={labelCls}>Status</label><select id="pt-status" name="status" defaultValue={p?.status ?? "active"} className={inputCls}><option value="active">Active</option><option value="paused">Paused (cannot sign in)</option></select></div>
      </Group>
      <Group title="Commission">
        <div><label htmlFor="pt-kind" className={labelCls}>Kind</label><select id="pt-kind" name="commission_kind" defaultValue={p?.commission_kind ?? "flat"} className={inputCls}><option value="flat">Rupees per student</option><option value="percent">Percent of the seat fee</option></select></div>
        <div><label htmlFor="pt-value" className={labelCls}>How much</label><input id="pt-value" name="commission_value" inputMode="decimal" defaultValue={p?.commission_value ?? 0} className={inputCls} /></div>
        <div className="sm:col-span-2"><label htmlFor="pt-on" className={labelCls}>Earned when the student</label><select id="pt-on" name="commission_on" defaultValue={p?.commission_on ?? "admitted"} className={inputCls}><option value="admitted">is admitted</option><option value="applied">applies</option></select></div>
      </Group>
    </div>
  );
}
