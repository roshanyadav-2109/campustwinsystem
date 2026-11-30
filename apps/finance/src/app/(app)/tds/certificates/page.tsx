import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { amt, fmtDate } from "@/lib/format";
import { tyNow, tyLabel } from "@/lib/tax";
import { PageHeader, Section, Table, td, Empty, inputBase, btnGhost } from "@/components/ui";
import { PrintButton } from "@/components/print-button";

export const metadata = { title: "TDS statements for payees" };

type Cert = { deductor: { name: string | null; tan: string | null; pan: string | null }; deductee: { name: string; pan: string | null; address: string | null };
  tax_year: number; rows: { quarter: number; section_code: string; credit_date: string; amount_paid: number; rate: number; tds: number; bsr: string | null; serial: string | null; deposit_date: string | null }[] };

export default async function Page({ searchParams }: { searchParams: Promise<{ ty?: string; party?: string }> }) {
  const { db, org } = await requireBooks();
  const sp = await searchParams;
  const now = tyNow();
  const ty = /^20\d\d$/.test(sp.ty ?? "") ? Number(sp.ty) : now.ty;
  const party = /^\d+$/.test(sp.party ?? "") ? Number(sp.party) : null;
  const l = loose(db);
  const { data: who } = await l.from("tds_deduction").select("party_id, party:party!tds_deduction_org_id_party_id_fkey(name)").eq("org_id", org.id).eq("tax_year", ty).eq("status", "deducted").gt("tds_amount", 0).limit(500);
  const people = [...new Map(((who ?? []) as { party_id: number; party: { name: string } | null }[]).map((w) => [w.party_id, w.party?.name ?? ""])).entries()];
  const cert = party ? ((await l.rpc("tds_certificate_data", { p_org: org.id, p_ty: ty, p_party: party })).data as Cert | null) : null;
  return (
    <div className="space-y-6">
      <PageHeader title="TDS statements for payees" sub="A summary of the tax you deducted from one person in a year, to hand over until the official certificate is available on TRACES after the return is processed.">
        <form className="flex items-center gap-2 print:hidden">
          <select name="ty" defaultValue={String(ty)} aria-label="Year" className={`${inputBase} w-auto`}>{[now.ty, now.ty - 1, now.ty - 2].map((y) => <option key={y} value={y}>{tyLabel(y)}</option>)}</select>
          <select name="party" defaultValue={party ? String(party) : ""} aria-label="Payee" className={`${inputBase} w-auto`}><option value="">Choose a payee</option>{people.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>
          <button className={btnGhost}>Show</button>{cert && <PrintButton />}
        </form>
      </PageHeader>
      {cert ? (
        <Section title={`Statement of tax deducted, ${tyLabel(cert.tax_year)}`}>
          <dl className="mb-4 grid gap-x-8 gap-y-1 text-[13.5px] sm:grid-cols-2">
            <div><dt className="text-cx-muted">Deducted by</dt><dd className="text-cx-text">{cert.deductor.name} · TAN {cert.deductor.tan ?? "not set"} · PAN {cert.deductor.pan ?? "not set"}</dd></div>
            <div><dt className="text-cx-muted">Paid to</dt><dd className="text-cx-text">{cert.deductee.name} · PAN {cert.deductee.pan ?? "not given"}</dd></div>
          </dl>
          <Table head={[{ label: "Quarter" }, { label: "Section code" }, { label: "Date" }, { label: "Paid", right: true }, { label: "Rate", right: true }, { label: "Tax deducted", right: true }, { label: "Deposited (BSR, serial, date)" }]}>
            {cert.rows.map((r, i) => (
              <tr key={i}><td className={td}>Q{r.quarter}</td><td className={td}>{r.section_code}</td><td className={td}>{fmtDate(r.credit_date)}</td><td className={`${td} text-right tabular-nums`}>{amt(r.amount_paid)}</td><td className={`${td} text-right tabular-nums`}>{Number(r.rate)}%</td>
                <td className={`${td} text-right tabular-nums`}>{amt(r.tds)}</td><td className={td}>{r.bsr ? `${r.bsr}, ${r.serial}, ${fmtDate(r.deposit_date)}` : "Not deposited yet"}</td></tr>
            ))}
          </Table>
          <p className="mt-3 text-[12.5px] text-cx-muted">This is a summary from the books, not the statutory certificate. The certificate itself is downloaded from TRACES once the quarterly return is processed.</p>
        </Section>
      ) : <Section><Empty>{people.length ? "Choose a payee to see the statement." : "No tax was deducted in this year."}</Empty></Section>}
    </div>
  );
}
