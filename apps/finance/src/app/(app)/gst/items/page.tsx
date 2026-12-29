import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { CATEGORIES } from "@/lib/tax";
import { PageHeader, Section, Table, td, Empty, labelCls, inputCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveTaxItem } from "@/app/(app)/tax-actions";

export const metadata = { title: "Items and GST codes" };

export default async function Page() {
  const { db, org, canWrite } = await requireBooks();
  const [{ data: items }, { data: accounts }] = await Promise.all([
    loose(db).from("tax_item").select("id, name, hsn_sac, is_service, uqc, category, default_rate").eq("org_id", org.id).order("name"),
    db.from("account").select("id, code, name").eq("org_id", org.id).eq("is_group", false).eq("active", true).in("root_type", ["income", "expense"]).order("code"),
  ]);
  return (
    <div>
      <PageHeader title="Items and GST codes" sub="Pick these on an invoice or bill to fill the code, the supply category and the usual rate. Use 4 digits up to ₹5 crore turnover, 6 above." />
      <Section flush>
        {(items ?? []).length ? (
          <Table head={[{ label: "Item" }, { label: "HSN or SAC" }, { label: "Supply" }, { label: "Usual GST", right: true }]}>
            {(items ?? []).map((i: { id: number; name: string; hsn_sac: string; category: string; default_rate: number }) => (
              <tr key={i.id}><td className={td}>{i.name}</td><td className={td}>{i.hsn_sac}</td><td className={td}>{CATEGORIES.find(([k]) => k === i.category)?.[1].split(" (")[0]}</td><td className={`${td} text-right tabular-nums`}>{i.category === "taxable" ? `${i.default_rate}%` : ""}</td></tr>
            ))}
          </Table>
        ) : <Empty>No items yet. Run the tax setup in GST settings for a starter list.</Empty>}
      </Section>
      {canWrite && (
        <div className="mt-6">
          <Section title="Add an item">
            <ActionForm action={saveTaxItem} className="grid gap-3 sm:grid-cols-3" reset>
              <div className="sm:col-span-2"><label htmlFor="name" className={labelCls}>Name</label><input id="name" name="name" required maxLength={160} className={inputCls} /></div>
              <div><label htmlFor="hsn_sac" className={labelCls}>HSN or SAC (4 to 8 digits)</label><input id="hsn_sac" name="hsn_sac" required pattern="[0-9]{4,8}" inputMode="numeric" className={inputCls} /></div>
              <div><label htmlFor="category" className={labelCls}>Supply is</label><select required id="category" name="category" className={inputCls}>{CATEGORIES.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></div>
              <div><label htmlFor="default_rate" className={labelCls}>Usual GST %</label><input id="default_rate" name="default_rate" inputMode="decimal" defaultValue="0" className={inputCls} /></div>
              <div><label htmlFor="uqc" className={labelCls}>Unit (NOS, KGS, MTR)</label><input id="uqc" name="uqc" defaultValue="NOS" maxLength={5} className={inputCls} /></div>
              <div><label htmlFor="is_service" className={labelCls}>Goods or service</label><select required id="is_service" name="is_service" className={inputCls}><option value="service">Service</option><option value="goods">Goods</option></select></div>
              <div>
                <label htmlFor="account_id" className={labelCls}>Usual account</label>
                <select id="account_id" name="account_id" className={inputCls}><option value="">None</option>{(accounts ?? []).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select>
              </div>
              <div className="flex items-end"><Submit className={btnPrimary}>Add</Submit></div>
            </ActionForm>
          </Section>
        </div>
      )}
    </div>
  );
}
