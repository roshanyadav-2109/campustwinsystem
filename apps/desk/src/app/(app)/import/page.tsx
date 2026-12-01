import { requireOwnerOrAdmin } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, Status } from "@/components/ui";
import { ImportForm } from "./import-form";

export const metadata = { title: "Import tickets" };

type Batch = { id: number; source_product: string; file_name: string | null; status: string; counts: Record<string, number>; created_at: string };

export default async function ImportTickets() {
  const ctx = await requireOwnerOrAdmin();
  const { data } = await loose(ctx.db).from("import_batch").select("id, source_product, file_name, status, counts, created_at").eq("org_id", ctx.org.id).order("id", { ascending: false }).limit(15);
  const rows = (data ?? []) as Batch[];
  return (
    <div className="max-w-[900px] space-y-4">
      <PageHeader title="Import tickets" sub="Bring tickets from another help desk or spreadsheet. Check first, then import." />
      <Section title="Choose a file" desc="Columns: subject, description, requester_name, requester_email, requester_phone, type, category, kind, priority, status, source_ref (the old ticket number), created_at, resolved_at. Only subject and description are needed.">
        {ctx.readOnly ? <p className="text-[13.5px] text-cx-muted">This desk is read-only until the plan is paid, so nothing can be imported.</p> : <ImportForm />}
      </Section>
      <Section title="Earlier imports" flush>
        {rows.length === 0 ? <Empty>No imports yet.</Empty> : (
          <Table head={[{ label: "When" }, { label: "From" }, { label: "File" }, { label: "Result" }]}>
            {rows.map((b) => (
              <tr key={b.id}>
                <td className={td}>{fmtWhen(b.created_at)}</td>
                <td className={td}><span className="font-mono text-[12px]">{b.source_product}</span></td>
                <td className={td}>{b.file_name ?? ""}</td>
                <td className={td}>
                  <Status tone={b.status === "done" ? "ok" : b.status === "cancelled" ? "off" : "warn"}>{b.status === "done" ? "Imported" : b.status === "cancelled" ? "Cancelled" : b.status === "running" ? "Part imported" : "Checked, not imported"}</Status>
                  <div className="text-[12px] text-cx-muted">{b.counts?.done ?? 0} imported · {b.counts?.duplicate ?? 0} skipped as repeats · {(b.counts?.invalid ?? 0) + (b.counts?.failed ?? 0)} with problems</div>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
    </div>
  );
}
