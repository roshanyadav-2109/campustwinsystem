import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveClass, setupAssets } from "../actions";

export const metadata = { title: "Asset classes" };
type C = { id: number; name: string; method: string; life_years: string | null; book_rate: string | null; residual_pct: string; tax_rate: string | null; tax_block: string | null; asset_account_id: number; accum_account_id: number; expense_account_id: number };
type A = { id: number; code: string; name: string; root_type: string };

export default async function Classes() {
  const { db, org, canWrite } = await requireBooks();
  const l = loose(db);
  const [{ data }, { data: accs }] = await Promise.all([
    l.from("asset_class").select("*").eq("org_id", org.id).order("name"),
    l.from("account").select("id, code, name, root_type").eq("org_id", org.id).eq("active", true).eq("is_group", false).order("code").limit(1000),
  ]);
  const list = (data ?? []) as C[];
  const accounts = (accs ?? []) as A[];
  const name = new Map(accounts.map((a) => [a.id, `${a.code} ${a.name}`]));
  const opt = (rt: string[]) => accounts.filter((a) => rt.includes(a.root_type)).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>);
  return (
    <div>
      <PageHeader title="Types and rates" sub="Life and residual value follow Schedule II of the Companies Act; the tax rate is the Income-tax block rate. The starting values are only a start: check them with your auditor.">
        {canWrite && <ActionForm action={setupAssets}><Submit className={btnGhost} pending="Adding">Add starter classes</Submit></ActionForm>}
      </PageHeader>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Section flush>
          {list.length ? (
            <Table head={[{ label: "Class" }, { label: "Method" }, { label: "Life", right: true }, { label: "Yearly loss %", right: true }, { label: "Value left %", right: true }, { label: "Tax %", right: true }, { label: "Accounts" }]}>
              {list.map((c) => (
                <tr key={c.id}>
                  <td className={td}>{c.name}{c.tax_block && <div className="text-[12px] text-cx-muted">{c.tax_block}</div>}</td>
                  <td className={td}>{c.method === "wdv" ? "Written down" : "Straight line"}</td>
                  <td className={`${td} text-right tabular-nums`}>{c.life_years ?? ""}</td><td className={`${td} text-right tabular-nums`}>{c.book_rate ?? ""}</td>
                  <td className={`${td} text-right tabular-nums`}>{c.residual_pct}</td><td className={`${td} text-right tabular-nums`}>{c.tax_rate ?? ""}</td>
                  <td className={`${td} text-[12px]`}>{name.get(c.asset_account_id)}<br />{name.get(c.accum_account_id)}<br />{name.get(c.expense_account_id)}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No classes yet. Add the starter classes or make your own.</Empty>}
        </Section>
        {canWrite && (
          <Section title="Add or change a class" desc="Use the exact name of an existing class to change it.">
            <ActionForm action={saveClass} reset className="space-y-3">
              <div><label htmlFor="name" className={labelCls}>Name</label><input id="name" name="name" required maxLength={80} list="class-names" className={inputCls} />
                <datalist id="class-names">{list.map((c) => <option key={c.id} value={c.name} />)}</datalist></div>
              <div className="grid grid-cols-2 gap-3">
                <div><label htmlFor="method" className={labelCls}>Method</label><select required id="method" name="method" className={inputCls}><option value="slm">Straight line</option><option value="wdv">Written down value</option></select></div>
                <div><label htmlFor="life_years" className={labelCls}>Life (years)</label><input id="life_years" name="life_years" inputMode="decimal" className={inputCls} /></div>
                <div><label htmlFor="book_rate" className={labelCls}>WDV rate % a year</label><input id="book_rate" name="book_rate" inputMode="decimal" className={inputCls} /></div>
                <div><label htmlFor="residual_pct" className={labelCls}>Value left %</label><input id="residual_pct" name="residual_pct" inputMode="decimal" defaultValue="5" className={inputCls} /></div>
                <div><label htmlFor="tax_rate" className={labelCls}>Income-tax rate %</label><input id="tax_rate" name="tax_rate" inputMode="decimal" className={inputCls} /></div>
                <div><label htmlFor="tax_block" className={labelCls}>Tax block</label><input id="tax_block" name="tax_block" maxLength={80} className={inputCls} /></div>
              </div>
              <div><label htmlFor="asset_account_id" className={labelCls}>Cost account</label><select id="asset_account_id" name="asset_account_id" required className={inputCls}>{opt(["asset"])}</select></div>
              <div><label htmlFor="accum_account_id" className={labelCls}>Account for value lost so far</label><select id="accum_account_id" name="accum_account_id" required className={inputCls}>{opt(["asset", "liability"])}</select></div>
              <div><label htmlFor="expense_account_id" className={labelCls}>Account for value lost (expense)</label><select id="expense_account_id" name="expense_account_id" required className={inputCls}>{opt(["expense"])}</select></div>
              <Submit className={btnPrimary} pending="Saving">Save class</Submit>
            </ActionForm>
          </Section>
        )}
      </div>
    </div>
  );
}
