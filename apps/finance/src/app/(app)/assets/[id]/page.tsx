import { notFound } from "next/navigation";
import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST, amt, fmtDate } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { disposeAsset } from "../actions";

export const metadata = { title: "Asset" };
type A = { id: number; tag: string; name: string; cost: string; residual: string; in_use_from: string; purchase_date: string | null; location: string | null; serial_no: string | null; status: string; disposed_on: string | null; opening_accum: string; verified_on: string | null; class_id: number };
type D = { id: number; amount: string; upto: string; run_id: number | null };
type Disp = { date: string; proceeds: string; catchup: string; wdv: string; gain_loss: string; status: string };
type Acc = { id: number; code: string; name: string };

export default async function AssetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const { db, org, canWrite } = await requireBooks();
  const l = loose(db);
  const { data: a } = await l.from("asset").select("*").eq("org_id", org.id).eq("id", Number(id)).maybeSingle();
  if (!a) notFound();
  const asset = a as A;
  const [{ data: cls }, { data: deps }, { data: disp }, { data: accs }] = await Promise.all([
    l.from("asset_class").select("name").eq("id", asset.class_id).maybeSingle(),
    l.from("asset_dep").select("id, amount, upto, run_id").eq("asset_id", asset.id).order("upto", { ascending: false }).limit(60),
    l.from("asset_disposal").select("date, proceeds, catchup, wdv, gain_loss, status").eq("asset_id", asset.id).neq("status", "cancelled").maybeSingle(),
    l.from("account").select("id, code, name").eq("org_id", org.id).eq("active", true).eq("is_group", false).in("account_type", ["bank", "cash", "receivable"]).order("code"),
  ]);
  const posted = ((deps ?? []) as D[]);
  const d = disp as Disp | null;
  const sumDep = posted.reduce((s, x) => s + Number(x.amount), 0);

  return (
    <div className="space-y-4">
      <PageHeader title={asset.name} sub={`${asset.tag} · ${(cls as { name: string } | null)?.name ?? ""} · in use from ${fmtDate(asset.in_use_from)}${asset.location ? ` · ${asset.location}` : ""}`} />
      <Section title="Figures">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-[13.5px] md:grid-cols-4">
          <div><dt className="text-cx-muted">Cost</dt><dd className="tabular-nums">{amt(asset.cost)}</dd></div>
          <div><dt className="text-cx-muted">Residual value</dt><dd className="tabular-nums">{amt(asset.residual)}</dd></div>
          <div><dt className="text-cx-muted">Depreciation brought forward</dt><dd className="tabular-nums">{amt(asset.opening_accum)}</dd></div>
          <div><dt className="text-cx-muted">Depreciation in this system</dt><dd className="tabular-nums">{amt(sumDep)}</dd></div>
          <div><dt className="text-cx-muted">Written-down value</dt><dd className="tabular-nums">{amt(Number(asset.cost) - Number(asset.opening_accum) - sumDep)}</dd></div>
          <div><dt className="text-cx-muted">Serial number</dt><dd>{asset.serial_no ?? ""}</dd></div>
          <div><dt className="text-cx-muted">Last verified</dt><dd>{asset.verified_on ? fmtDate(asset.verified_on) : "Never"}</dd></div>
        </dl>
      </Section>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Section flush title="Depreciation posted">
          {posted.length ? (
            <Table head={[{ label: "Up to" }, { label: "Amount", right: true }]}>
              {posted.map((x) => <tr key={x.id}><td className={td}>{fmtDate(x.upto)}</td><td className={`${td} text-right tabular-nums`}>{amt(x.amount)}</td></tr>)}
            </Table>
          ) : <Empty>None yet.</Empty>}
        </Section>
        {d ? (
          <Section title={d.status === "posted" ? "Disposed" : "Disposal waiting for approval"}>
            <dl className="space-y-1 text-[13.5px]">
              <div className="flex justify-between"><dt className="text-cx-muted">Date</dt><dd>{fmtDate(d.date)}</dd></div>
              <div className="flex justify-between"><dt className="text-cx-muted">Depreciation to date</dt><dd className="tabular-nums">{amt(d.catchup)}</dd></div>
              <div className="flex justify-between"><dt className="text-cx-muted">Written-down value</dt><dd className="tabular-nums">{amt(d.wdv)}</dd></div>
              <div className="flex justify-between"><dt className="text-cx-muted">Sale amount</dt><dd className="tabular-nums">{amt(d.proceeds)}</dd></div>
              <div className="flex justify-between font-medium"><dt>{Number(d.gain_loss) >= 0 ? "Profit on sale" : "Loss on sale"}</dt><dd className="tabular-nums">{amt(Math.abs(Number(d.gain_loss)))}</dd></div>
            </dl>
            {d.status !== "posted" && canWrite && (
              <ActionForm action={disposeAsset} className="mt-3"><input type="hidden" name="id" value={asset.id} /><input type="hidden" name="date" value={d.date} />
                <input type="hidden" name="proceeds" value={d.proceeds} /><Submit className={btnPrimary} pending="Posting">Post now (after approval)</Submit></ActionForm>
            )}
          </Section>
        ) : asset.status === "active" && canWrite ? (
          <Section title="Sell or scrap this asset" desc="Posts depreciation up to the date, removes cost and accumulated depreciation, and books the profit or loss.">
            <ActionForm action={disposeAsset} className="space-y-3">
              <input type="hidden" name="id" value={asset.id} />
              <div><label htmlFor="date" className={labelCls}>Date</label><input id="date" name="date" type="date" required defaultValue={todayIST()} className={inputCls} /></div>
              <div><label htmlFor="proceeds" className={labelCls}>Sale amount (0 if scrapped)</label><input id="proceeds" name="proceeds" inputMode="decimal" defaultValue="0" className={inputCls} /></div>
              <div><label htmlFor="account_id" className={labelCls}>Money goes to</label>
                <select id="account_id" name="account_id" className={inputCls}><option value="">Nothing received</option>{((accs ?? []) as Acc[]).map((x) => <option key={x.id} value={x.id}>{x.code} {x.name}</option>)}</select></div>
              <div><label htmlFor="narration" className={labelCls}>Note</label><input id="narration" name="narration" maxLength={300} className={inputCls} /></div>
              <Submit className={btnPrimary} pending="Posting">Post disposal</Submit>
            </ActionForm>
          </Section>
        ) : null}
      </div>
    </div>
  );
}
