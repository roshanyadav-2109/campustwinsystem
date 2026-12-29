import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST, fyOf, amt, fmtDate } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { runDepreciation, cancelRun, verifyAssets } from "../actions";

export const metadata = { title: "Value lost with use" };
type Run = { id: number; as_of: string; kind: string; status: string; total: string; assets: number; voucher_id: number | null };
type Tax = { class_name: string; tax_block: string | null; rate: string; opening_wdv: string; additions_full: string; additions_half: string; sales: string; depreciation: string; closing_wdv: string };
type Ver = { id: number; tag: string; name: string; location: string | null; verified_on: string | null; verified_note: string | null };

export default async function Depreciation({ searchParams }: { searchParams: Promise<{ fy?: string }> }) {
  const { db, org, canWrite } = await requireBooks();
  const sp = await searchParams;
  const today = todayIST();
  const fy = /^\d{4}-\d{2}$/.test(sp.fy ?? "") ? sp.fy! : fyOf(today).label;
  const l = loose(db);
  const [{ data: runs }, { data: tax }, { data: ver }] = await Promise.all([
    l.from("asset_run").select("id, as_of, kind, status, total, assets, voucher_id").eq("org_id", org.id).neq("status", "cancelled").order("as_of", { ascending: false }).limit(36),
    l.rpc("rpt_tax_block", { p_org: org.id, p_fy: fy }),
    l.from("asset").select("id, tag, name, location, verified_on, verified_note").eq("org_id", org.id).eq("status", "active").order("location", { ascending: true, nullsFirst: false }).order("tag").limit(1000),
  ]);
  const list = (runs ?? []) as Run[];
  const latest = list.find((r) => r.status === "posted");
  const blocks = (tax ?? []) as Tax[];
  const verify = (ver ?? []) as Ver[];
  const sum = (k: keyof Tax) => blocks.reduce((a, r) => a + Number(r[k]), 0);

  return (
    <div className="space-y-4">
      <PageHeader title="Value lost with use" sub="Each run posts one journal for all assets, up to the month end. Running twelve months or the whole year gives the same figure." />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Section flush title="Runs">
          {list.length ? (
            <Table head={[{ label: "Up to" }, { label: "Kind" }, { label: "Things you own", right: true }, { label: "Amount", right: true }, { label: "Status" }, { label: "" }]}>
              {list.map((r) => (
                <tr key={r.id}>
                  <td className={td}>{fmtDate(r.as_of)}</td><td className={td}>{r.kind === "annual" ? "Year end" : "Monthly"}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.assets}</td><td className={`${td} text-right tabular-nums`}>{amt(r.total)}</td>
                  <td className={td}>{r.status === "posted" ? "Recorded" : "Waiting for approval"}</td>
                  <td className={`${td} text-right`}>
                    {canWrite && (r.status === "draft" || r.id === latest?.id) && (
                      <ActionForm action={cancelRun}><input type="hidden" name="id" value={r.id} /><Submit className={btnQuiet} pending="...">Cancel run</Submit></ActionForm>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No value lost with use recorded yet.</Empty>}
        </Section>
        {canWrite && (
          <Section title="Work out value lost">
            <ActionForm action={runDepreciation} className="space-y-3">
              <div><label htmlFor="as_of" className={labelCls}>Any day in the month (or year)</label><input id="as_of" name="as_of" type="date" required defaultValue={today} className={inputCls} /></div>
              <div><label htmlFor="kind" className={labelCls}>Up to</label>
                <select required id="kind" name="kind" className={inputCls}><option value="monthly">The end of that month</option><option value="annual">The end of that financial year</option></select></div>
              <Submit className={btnPrimary} pending="Posting">Record value lost</Submit>
            </ActionForm>
          </Section>
        )}
      </div>

      <Section flush title={`Income-tax block schedule ${fy}`} desc="Block rate on opening value today, half rate when used for under 180 days. A working for your auditor, not a filed return."
        right={<a href={`/api/f-report?r=tax_block&fy=${fy}`} className={btnGhost}>Download CSV</a>}>
        {blocks.length ? (
          <Table head={[{ label: "Class" }, { label: "Rate %", right: true }, { label: "Value at start", right: true }, { label: "Added (180 days or more)", right: true }, { label: "Added (under 180)", right: true }, { label: "Sold", right: true }, { label: "Value lost with use", right: true }, { label: "Value at end", right: true }]}>
            {blocks.map((b) => (
              <tr key={b.class_name}><td className={td}>{b.class_name}</td><td className={`${td} text-right tabular-nums`}>{b.rate}</td>
                {(["opening_wdv", "additions_full", "additions_half", "sales", "depreciation", "closing_wdv"] as const).map((k) => <td key={k} className={`${td} text-right tabular-nums`}>{amt(b[k])}</td>)}</tr>
            ))}
            <tr className="font-medium"><td className={td}>Total</td><td className={td} />
              {(["opening_wdv", "additions_full", "additions_half", "sales", "depreciation", "closing_wdv"] as const).map((k) => <td key={k} className={`${td} text-right tabular-nums`}>{amt(sum(k))}</td>)}</tr>
          </Table>
        ) : <Empty>No assets in use in {fy}.</Empty>}
      </Section>

      <Section flush title="Count and check" desc="Tick what was found in place on the day of the check.">
        {verify.length ? (
          <ActionForm action={verifyAssets}>
            <Table head={[{ label: "" }, { label: "Item" }, { label: "Location" }, { label: "Last verified" }]}>
              {verify.map((a) => (
                <tr key={a.id}><td className={td}><input type="checkbox" name="ids" value={a.id} aria-label={`Verified ${a.name}`} disabled={!canWrite} /></td>
                  <td className={td}>{a.name} <span className="text-[12px] text-cx-faint">{a.tag}</span></td><td className={td}>{a.location}</td><td className={td}>{a.verified_on ? fmtDate(a.verified_on) : "Never"}</td></tr>
              ))}
            </Table>
            {canWrite && (
              <div className="flex flex-wrap items-end gap-3 px-5 py-3">
                <div><label htmlFor="vdate" className={labelCls}>Date of check</label><input required id="vdate" name="date" type="date" defaultValue={today} className={inputCls} /></div>
                <div><label htmlFor="vnote" className={labelCls}>Note</label><input id="vnote" name="note" maxLength={200} className={inputCls} /></div>
                <Submit className={btnPrimary} pending="Saving">Mark verified</Submit>
              </div>
            )}
          </ActionForm>
        ) : <Empty>No active assets.</Empty>}
      </Section>
    </div>
  );
}
