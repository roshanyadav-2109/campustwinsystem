import { requireOwnerOrAdmin } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, Status } from "@/components/ui";
import { ReceivedButton } from "@/components/import/received-button";
import { ImportForm } from "./import-form";

export const metadata = { title: "Import old requests" };

type Batch = { id: number; source_product: string; file_name: string | null; status: string; counts: Record<string, number>; created_at: string };

export default async function ImportTickets() {
  const ctx = await requireOwnerOrAdmin();
  const { data } = await loose(ctx.db).from("import_batch").select("id, source_product, file_name, status, counts, created_at").eq("org_id", ctx.org.id).order("id", { ascending: false }).limit(15);
  const rows = (data ?? []) as Batch[];
  const [{ data: kept }, { data: maps }] = await Promise.all([
    loose(ctx.db).from("kept_file").select("id, batch_id").eq("org_id", ctx.org.id).eq("kind", "tickets").order("id", { ascending: false }).limit(50),
    loose(ctx.db).from("import_map").select("heading, target").eq("org_id", ctx.org.id).eq("kind", "tickets"),
  ]);
  const files = new Map(((kept ?? []) as { id: number; batch_id: number }[]).map((f) => [f.batch_id, f.id]));
  const remembered = Object.fromEntries(((maps ?? []) as { heading: string; target: string }[]).map((m) => [m.heading, m.target]));
  return (
    <div className="max-w-[900px] space-y-4">
      <PageHeader back={{ href: "/settings", label: "Settings" }} title="Import old requests" />
      <Section title="Choose a file" desc="A file from any software. Match its columns to ours; the rest are kept on each request. Only the subject is needed.">
        {ctx.readOnly ? <p className="text-[13.5px] text-cx-muted">Desk is read-only until the plan is paid, so nothing can be imported.</p> : <ImportForm remembered={remembered} />}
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
                  <div className="text-[12px] text-cx-muted">{b.counts?.done ?? 0} imported, {b.counts?.duplicate ?? 0} skipped as repeats, {(b.counts?.invalid ?? 0) + (b.counts?.failed ?? 0)} with problems</div>
                  {files.has(b.id) && <div className="mt-1.5 flex flex-wrap gap-2"><ReceivedButton file={files.get(b.id)!} /><ReceivedButton file={files.get(b.id)!} notes /></div>}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
    </div>
  );
}
