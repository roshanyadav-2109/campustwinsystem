import { requireAdmin } from "@/lib/context";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td } from "@/components/ui";
import { ImportClient } from "./import-client";

export const metadata = { title: "Import punches" };

export default async function ImportPunches() {
  const { db, org } = await requireAdmin();
  const { data: recent } = await db.from("device_import")
    .select("id, file_name, label, row_count, matched, unmatched, duplicates, date_from, date_to, status, created_at")
    .eq("org_id", org.id).order("created_at", { ascending: false }).limit(10);

  // investor demo only: a few employee codes, for Twin Agent's sample punch file
  const { data: demoCodes } = process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1"
    ? await db.from("employee").select("code").eq("org_id", org.id).not("code", "is", null).order("code").limit(12)
    : { data: null };
  return (
    <div>
      {demoCodes?.length ? <span hidden data-twin-codes={(demoCodes as { code: string | null }[]).map((e) => e.code).filter(Boolean).join(",")} /> : null}
      <PageHeader title="Bring in machine attendance" sub="From the software of an eSSL, ZKTeco or similar machine" />
      <div className="mb-4">
        <Section title="Choose the file">
          <p className="mb-4 max-w-[70ch] text-[13.5px] text-cx-text-2">
            Save the punches from the machine software as Excel (.xlsx), CSV or text, with the employee code, date and time on each row. Importing the same file twice is safe.
          </p>
          <ImportClient />
        </Section>
      </div>
      <Section title="Recent imports" flush>
        {recent?.length ? (
          <Table head={[{ label: "File" }, { label: "Days" }, { label: "Rows", right: true }, { label: "Unknown codes", right: true }, { label: "Already in", right: true }]}>
            {recent.map((r) => (
              <tr key={r.id}>
                <td className={td}><span className="text-cx-text">{r.label || r.file_name || "Import"}</span><div className="text-[12.5px] text-cx-muted">{fmtDate(r.created_at.slice(0, 10))}{r.status === "open" && ", not finished"}</div></td>
                <td className={td}>{r.date_from ? `${fmtDate(r.date_from)}${r.date_to && r.date_to !== r.date_from ? ` to ${fmtDate(r.date_to)}` : ""}` : ""}</td>
                <td className={`${td} text-right tabular-nums`}>{r.row_count.toLocaleString("en-IN")}</td>
                <td className={`${td} text-right tabular-nums`}>{r.unmatched.toLocaleString("en-IN")}</td>
                <td className={`${td} text-right tabular-nums`}>{r.duplicates.toLocaleString("en-IN")}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No file imported yet.</Empty>}
      </Section>
    </div>
  );
}
