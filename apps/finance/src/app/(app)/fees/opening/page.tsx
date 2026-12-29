import { feeCtx } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { amt, fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { importOpening } from "../extras-actions";

export const metadata = { title: "Old unpaid fees" };

// 0863 (G10): what each payer owed when the institution started keeping fees here, as one charge per payer under "Opening dues".
export default async function Opening() {
  const { db, org, books, readOnly } = await feeCtx("setup");
  const l = loose(db);
  const [runs, accts] = await Promise.all([
    l.from("fee_batch").select("id, run_on, payers, total, created_at").eq("org_id", org.id).eq("kind", "charge").eq("label", "Opening dues imported").order("id", { ascending: false }).limit(20),
    books ? db.from("account").select("id, code, name").eq("org_id", org.id).eq("is_group", false).eq("active", true).order("code") : Promise.resolve({ data: [] }),
  ]);
  const rs = (runs.data ?? []) as { id: number; run_on: string; payers: number; total: number }[];
  return (
    <div>
      <PageHeader title="Old unpaid fees" sub="What students owed before these books" />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Section title="Import" desc="One row per student. A student who already has opening dues is skipped, so the same file can be loaded again safely.">
          {readOnly ? <Empty>Your plan has ended, so nothing can be changed. The owner or finance head chooses a plan under Settings.</Empty> : (
            <ActionForm action={importOpening} className="grid gap-3">
              <div>
                <label className={labelCls} htmlFor="o-csv">Rows (CSV with a header row)</label>
                <textarea id="o-csv" name="csv" rows={10} className={`${inputCls} font-mono text-[12.5px]`} required
                  placeholder={"admission_no,amount,due_date,label,campus\nA-1021,12500,2026-04-30,Dues of 2025-26,"} />
                <p className="mt-1 text-[12.5px] text-cx-muted">admission_no and amount are needed. due_date (YYYY-MM-DD) is today when empty. campus (name) only when an admission number is used at two campuses.</p>
              </div>
              {books && (
                <div>
                  <label className={labelCls} htmlFor="o-acc">Credited to (the first time only)</label>
                  <select id="o-acc" name="account_id" className={inputCls}>
                    <option value="">Fees receivable brought forward (3300, made if missing)</option>
                    {((accts.data ?? []) as { id: number; code: string; name: string }[]).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
                  </select>
                </div>
              )}
              <div><Submit className={btnPrimary} pending="Importing">Import</Submit></div>
            </ActionForm>
          )}
        </Section>
        <Section title="Imports" flush>
          {rs.length ? (
            <Table head={[{ label: "On" }, { label: "Students", right: true }, { label: "Total", right: true }]}>
              {rs.map((r) => <tr key={r.id}><td className={td}>{fmtDate(r.run_on)}</td><td className={`${td} text-right tabular-nums`}>{r.payers}</td><td className={`${td} text-right tabular-nums`}>{amt(r.total)}</td></tr>)}
            </Table>
          ) : <Empty>None yet.</Empty>}
        </Section>
      </div>
    </div>
  );
}
