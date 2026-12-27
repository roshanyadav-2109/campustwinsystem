import Link from "next/link";
import { notFound } from "next/navigation";
import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST, fyOf, amt } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, btnPrimary, btnGhost, inputCls, Kpi, kpiStrip } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { commitCsv, cancelImport, mapLedger } from "../actions";
import { TallySteps } from "../tally-steps";
import { ReceivedButton } from "@/components/import/received-button";

export const metadata = { title: "Import review" };
type B = { id: number; kind: string; file_name: string | null; company: string | null; fy: string | null; status: string; counts: Record<string, number> };
type R = { id: number; row_no: number; kind: string; data: Record<string, unknown>; status: string; error: string | null };
type Acc = { id: number; code: string; name: string };
type Cmp = { ledger: string; kind: string; source_closing: string; books_closing: string; diff: string };

export default async function ImportReview({ params }: { params: Promise<{ batch: string }> }) {
  const { batch } = await params;
  if (!/^\d+$/.test(batch)) notFound();
  const { db, org, canWrite } = await requireBooks();
  const l = loose(db);
  const { data: b } = await l.from("import_batch").select("id, kind, file_name, company, fy, status, counts").eq("org_id", org.id).eq("id", Number(batch)).maybeSingle();
  if (!b) notFound();
  const bt = b as B;
  const { data: kf } = await l.from("kept_file").select("id").eq("org_id", org.id).eq("batch_id", bt.id).order("id", { ascending: false }).limit(1).maybeSingle();
  const tally = bt.kind === "tally";
  const [{ data: bad }, { data: led }, { data: accs }, cmp] = await Promise.all([
    l.from("import_row").select("id, row_no, kind, data, status, error").eq("batch_id", bt.id).in("status", ["error", "skipped", "waiting"]).order("row_no").limit(150),
    tally ? l.from("import_row").select("id, row_no, kind, data, status, error").eq("batch_id", bt.id).eq("kind", "ledger").order("row_no").limit(300) : Promise.resolve({ data: [] }),
    tally ? l.from("account").select("id, code, name").eq("org_id", org.id).eq("active", true).eq("is_group", false).order("code").limit(1000) : Promise.resolve({ data: [] }),
    tally && bt.status !== "cancelled" ? l.rpc("import_tb_compare", { p_batch: bt.id }) : Promise.resolve({ data: [] }),
  ]);
  const problems = (bad ?? []) as R[];
  const ledgers = (led ?? []) as R[];
  const accounts = (accs ?? []) as Acc[];
  const compare = ((cmp as { data: Cmp[] | null }).data ?? []) as Cmp[];
  const mastersDone = ledgers.length > 0 && ledgers.every((x) => x.status === "done" || x.status === "error") && ledgers.some((x) => x.status === "done");
  const c = bt.counts ?? {};
  const differing = compare.filter((x) => Number(x.diff) !== 0);
  const label = (r: R) => (r.kind === "voucher" ? `${r.data.type ?? ""} ${r.data.number ?? ""} ${r.data.date ?? ""}` : r.kind === "ledger" ? String(r.data.name ?? "") : String(r.data.name ?? r.data.code ?? r.data.account ?? ""));

  return (
    <div className="space-y-4">
      <PageHeader title={tally ? "Tally import" : "Import review"} sub={`${bt.file_name ?? ""}${bt.company ? `, company ${bt.company}` : ""}, ${bt.status === "staged" ? "waiting for your confirmation" : bt.status}`}>
        {kf && <ReceivedButton file={Number(kf.id)} />}
        <Link href="/import" className={btnGhost}>All imports</Link>
      </PageHeader>
      <div className={kpiStrip}>
        {tally ? (<><Kpi label="Ledgers" value={c.ledgers ?? 0} /><Kpi label="Vouchers to import" value={c.vouchers ?? 0} /><Kpi label="Skipped" value={c.skipped ?? 0} sub="cancelled, optional, orders" /><Kpi label="With problems" value={c.errors ?? 0} /></>)
          : (<><Kpi label="Rows" value={c.rows ?? 0} /><Kpi label="Ready" value={c.ok ?? 0} /><Kpi label="Left out" value={(c.errors ?? 0) + (c.skipped ?? 0)} />{bt.kind === "csv_opening" && <Kpi label="Debit less credit" value={amt((c.debit ?? 0) - (c.credit ?? 0))} sub="must be zero" />}</>)}
      </div>

      {canWrite && bt.status === "staged" && tally && <TallySteps batch={bt.id} defaultFy={bt.fy ?? fyOf(todayIST()).label} masters={mastersDone} hasVouchers={(c.vouchers ?? 0) > 0} />}
      {canWrite && bt.status === "staged" && !tally && (
        <Section title="Import the ready rows" desc={bt.kind === "csv_opening" ? `Opening balances for ${bt.fy} are posted as one voucher. They can wait for a second person's approval.` : "Rows with a problem are left out; fix them in the file and import that file again."}>
          <div className="flex gap-3">
            <ActionForm action={commitCsv}><input type="hidden" name="batch" value={bt.id} /><Submit className={btnPrimary} pending="Importing">Import {c.ok ?? 0} rows</Submit></ActionForm>
            <ActionForm action={cancelImport}><input type="hidden" name="batch" value={bt.id} /><Submit className={btnGhost} pending="...">Cancel</Submit></ActionForm>
          </div>
        </Section>
      )}

      {tally && compare.length > 0 && (
        <Section flush title="Check against the file" desc={differing.length ? `${differing.length} ledger(s) differ from the file. Before the vouchers are posted every ledger shows the difference; after posting every difference should be zero.` : "Every ledger in your books equals the figure in the file, to the paisa."}>
          <Table head={[{ label: "Ledger" }, { label: "In the file (Dr +)", right: true }, { label: "In your books", right: true }, { label: "Difference", right: true }]}>
            {compare.slice(0, 200).map((x) => (
              <tr key={x.ledger}><td className={td}>{x.ledger}</td><td className={`${td} text-right tabular-nums`}>{amt(x.source_closing)}</td><td className={`${td} text-right tabular-nums`}>{amt(x.books_closing)}</td>
                <td className={`${td} text-right tabular-nums ${Number(x.diff) !== 0 ? "text-cx-bad" : ""}`}>{amt(x.diff)}</td></tr>
            ))}
          </Table>
        </Section>
      )}

      {tally && canWrite && bt.status === "staged" && ledgers.length > 0 && (
        <Section flush title="Ledgers" desc="A ledger with the same name as an account in your chart goes to that account. To send one somewhere else, choose the account here before step 1.">
          <Table head={[{ label: "Tally ledger" }, { label: "Tally group" }, { label: "Opening (Dr -)", right: true }, { label: "Goes to" }]}>
            {ledgers.map((r) => (
              <tr key={r.id}><td className={td}>{String(r.data.name)}</td><td className={td}>{String(r.data.parent ?? "")}</td><td className={`${td} text-right tabular-nums`}>{amt(String(r.data.opening ?? 0))}</td>
                <td className={td}>
                  {r.status === "done" ? <span>{r.data.target === "party" ? "Customer or vendor" : "Account"} (done)</span> : (
                    <ActionForm action={mapLedger}><input type="hidden" name="row" value={r.id} /><input type="hidden" name="batch" value={bt.id} />
                      <div className="flex gap-2"><select name="account" defaultValue={String(r.data.map_account ?? "")} className={inputCls}><option value="">Automatic</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select>
                        <Submit className={btnGhost} pending="...">Set</Submit></div></ActionForm>)}
                  {r.error && <div className="text-[12px] text-cx-bad">{r.error}</div>}
                </td></tr>
            ))}
          </Table>
        </Section>
      )}

      <Section flush title="Rows left out or with problems">
        {problems.length ? (
          <Table head={[{ label: "Row", right: true }, { label: "What" }, { label: "Why" }]}>
            {problems.map((r) => <tr key={r.id}><td className={`${td} text-right tabular-nums`}>{r.row_no}</td><td className={td}>{label(r)}</td><td className={td}>{r.error}</td></tr>)}
          </Table>
        ) : <Empty>Nothing was left out.</Empty>}
      </Section>
    </div>
  );
}
