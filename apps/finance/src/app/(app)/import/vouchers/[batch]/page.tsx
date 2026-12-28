import Link from "next/link";
import { notFound } from "next/navigation";
import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { amt } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, btnGhost, inputCls, Kpi, kpiStrip } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { cancelImport } from "../../actions";
import { mapVchLedger } from "../actions";
import { VoucherSteps } from "./vch-steps";
import { ReceivedButton } from "@/components/import/received-button";

export const metadata = { title: "Voucher import review" };
type B = { id: number; file_name: string | null; status: string; source_format: string | null; layout: string | null; counts: Record<string, number> };
type R = { id: number; row_no: number; data: Record<string, unknown>; status: string; error: string | null };
type Acc = { id: number; code: string; name: string };

export default async function VoucherImportReview({ params }: { params: Promise<{ batch: string }> }) {
  const { batch } = await params;
  if (!/^\d+$/.test(batch)) notFound();
  const { db, org, canWrite } = await requireBooks();
  const l = loose(db);
  const { data: b } = await l.from("import_batch").select("id, file_name, status, source_format, layout, counts").eq("org_id", org.id).eq("kind", "csv_vouchers").eq("id", Number(batch)).maybeSingle();
  if (!b) notFound();
  const bt = b as B;
  const { data: kf } = await l.from("kept_file").select("id").eq("org_id", org.id).eq("batch_id", bt.id).order("id", { ascending: false }).limit(1).maybeSingle();
  const [{ data: rowsData }, { data: missing }, { data: accs }] = await Promise.all([
    l.from("import_row").select("id, row_no, data, status, error").eq("batch_id", bt.id).eq("kind", "voucher").order("row_no").limit(400),
    l.from("import_vline").select("ledger").eq("batch_id", bt.id).is("account_id", null).neq("ledger", "").limit(2000),
    canWrite && bt.status === "staged" ? l.from("account").select("id, code, name").eq("org_id", org.id).eq("active", true).eq("is_group", false).order("code").limit(1500) : Promise.resolve({ data: [] }),
  ]);
  const rows = (rowsData ?? []) as R[];
  const accounts = (accs ?? []) as Acc[];
  const unknown = [...new Set(((missing ?? []) as { ledger: string }[]).map((x) => x.ledger))].slice(0, 100);
  const c = bt.counts ?? {};
  const label = (r: R) => `${r.data.type ?? ""} ${r.data.number ?? ""}`.trim();
  const problems = rows.filter((r) => r.status !== "ok" && r.status !== "done");
  const shown = rows.filter((r) => r.status === "ok" || r.status === "done").slice(0, 60);
  return (
    <div className="space-y-4">
      <PageHeader title="Voucher import review" sub={`${bt.file_name ?? ""}, ${bt.source_format}, ${bt.status === "staged" ? "waiting for your confirmation" : bt.status}`}>
        {kf && <ReceivedButton file={Number(kf.id)} />}
        <Link href="/import/vouchers" className={btnGhost}>Voucher imports</Link>
      </PageHeader>
      <div className={kpiStrip}>
        <Kpi label="Vouchers in the file" value={c.vouchers ?? 0} /><Kpi label="Ready" value={c.ok ?? 0} sub={`${amt(c.amount ?? 0)} in all`} />
        <Kpi label="Already imported or repeated" value={c.skipped ?? 0} /><Kpi label="With problems" value={c.errors ?? 0} />
      </div>
      {canWrite && bt.status === "staged" && (
        <>
          <VoucherSteps batch={bt.id} ready={c.ok ?? 0} />
          <ActionForm action={cancelImport}><input type="hidden" name="batch" value={bt.id} /><Submit className={btnGhost} pending="...">Cancel this import</Submit></ActionForm>
        </>
      )}
      {canWrite && bt.status === "staged" && unknown.length > 0 && (
        <Section flush title="Names the books do not know" desc="Send each one to an account; the whole file is checked again. A name left here keeps its vouchers out of the import.">
          <Table head={[{ label: "In the file" }, { label: "Goes to" }]}>
            {unknown.map((u) => (
              <tr key={u}><td className={td}>{u}</td><td className={td}>
                <ActionForm action={mapVchLedger}><input type="hidden" name="batch" value={bt.id} /><input type="hidden" name="ledger" value={u} />
                  <div className="flex gap-2"><select name="account" className={inputCls} aria-label={`Account for ${u}`}><option value="">Choose an account</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select>
                    <Submit className={btnGhost} pending="...">Set</Submit></div></ActionForm></td></tr>
            ))}
          </Table>
        </Section>
      )}
      <Section flush title="Left out or with problems" desc="File row numbers count the header as row 1.">
        {problems.length ? (
          <Table head={[{ label: "File rows" }, { label: "Voucher" }, { label: "What happened" }]}>
            {problems.map((r) => <tr key={r.id}><td className={`${td} tabular-nums`}>{Array.isArray(r.data.src_rows) ? (r.data.src_rows as number[]).slice(0, 6).join(", ") : r.row_no}</td><td className={td}>{label(r)} {r.data.date ? `(${String(r.data.date)})` : ""}</td><td className={td}>{r.error}</td></tr>)}
          </Table>
        ) : <Empty>Nothing was left out.</Empty>}
      </Section>
      {shown.length > 0 && (
        <Section flush title={bt.status === "staged" ? "Ready to import (first 60)" : "Imported (first 60)"}>
          <Table head={[{ label: "Voucher" }, { label: "Date" }, { label: "Party or narration" }, { label: "State" }]}>
            {shown.map((r) => <tr key={r.id}><td className={td}>{label(r)}</td><td className={td}>{String(r.data.date ?? "")}</td><td className={td}>{String(r.data.party ?? r.data.narration ?? "")}</td>
              <td className={td}>{r.status === "done" ? (r.data.posted_as ? `Posted ${String(r.data.posted_as)}` : r.error ? "Draft (see note)" : "Draft") : "Ready"}{r.status === "done" && r.error ? <span className="block text-[12px] text-cx-bad">{r.error}</span> : null}</td></tr>)}
          </Table>
        </Section>
      )}
    </div>
  );
}
