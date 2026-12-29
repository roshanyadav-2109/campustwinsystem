import { bankCtx } from "@/lib/bank/ctx";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveVendorBank, removeVendorBank } from "../actions";

export const metadata = { title: "Suppliers' bank details" };

export default async function Page() {
  const ctx = await bankCtx("manage");
  const l = loose(ctx.db);
  const [{ data: parties }, { data: banks }] = await Promise.all([
    l.from("party").select("id, name, kind").eq("org_id", ctx.org.id).in("kind", ["vendor", "both"]).eq("active", true).order("name").limit(500),
    l.from("party_bank").select("party_id, holder, account_last4, ifsc, bank_name, updated_at").eq("org_id", ctx.org.id),
  ]);
  const ps = (parties ?? []) as { id: number; name: string }[];
  const bm = new Map(((banks ?? []) as { party_id: number; holder: string; account_last4: string; ifsc: string; bank_name: string | null; updated_at: string }[]).map((b) => [b.party_id, b]));
  return (
    <div>
      <PageHeader title="Suppliers' bank details" sub="Used only to build payment files. Account numbers are stored encrypted and shown masked. Changing a supplier's details is flagged to the approver for 14 days." />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Section flush>
          {ps.length ? (
            <Table head={[{ label: "Supplier" }, { label: "Account holder" }, { label: "Account" }, { label: "IFSC" }, { label: "Changed" }, { label: "" }]}>
              {ps.map((p) => {
                const b = bm.get(p.id);
                return (
                  <tr key={p.id}><td className={td}>{p.name}</td><td className={td}>{b?.holder ?? <span className="text-cx-bad">Not entered</span>}</td>
                    <td className={td}>{b ? `XXXX${b.account_last4}` : ""}</td><td className={td}>{b?.ifsc}{b?.bank_name ? ` ${b.bank_name}` : ""}</td><td className={td}>{b ? fmtDate(b.updated_at.slice(0, 10)) : ""}</td>
                    <td className={`${td} text-right`}>{b && <ActionForm action={removeVendorBank} className="inline"><input type="hidden" name="party" value={p.id} /><button className="text-[13px] text-cx-muted underline hover:text-cx-bad">Remove</button></ActionForm>}</td></tr>
                );
              })}
            </Table>
          ) : <Empty>No supplier yet. Add suppliers under Customers and suppliers.</Empty>}
        </Section>
        <Section title="Add or change details">
          <ActionForm action={saveVendorBank} reset className="grid gap-3">
            <div><label className={labelCls} htmlFor="v-p">Supplier</label><select id="v-p" name="party" className={inputCls} required><option value="">Choose</option>{ps.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
            <div><label className={labelCls} htmlFor="v-h">Account holder name</label><input id="v-h" name="holder" className={inputCls} required /></div>
            <div><label className={labelCls} htmlFor="v-a">Account number</label><input id="v-a" name="account" autoComplete="off" className={inputCls} required /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className={labelCls} htmlFor="v-i">IFSC</label><input id="v-i" name="ifsc" className={inputCls} required /></div>
              <div><label className={labelCls} htmlFor="v-b">Bank</label><input id="v-b" name="bank_name" className={inputCls} /></div>
            </div>
            <div><Submit className={btnPrimary} pending="Saving">Save</Submit></div>
          </ActionForm>
        </Section>
      </div>
    </div>
  );
}
