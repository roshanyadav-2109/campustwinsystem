/* eslint-disable @typescript-eslint/no-explicit-any */
import { libScope, LIB_TABS } from "@/lib/library/data";
import { UnitSwitch, SectionTabs } from "@/lib/library/ui";
import { PageHeader, Section, Empty, Table, td } from "@/components/ui";
import { fmtTime } from "@/lib/format";
import { TagImport } from "./tag-import";
import { withPeople, staffLink } from "@/lib/attach-people";

export const metadata = { title: "Tags and barcodes" };

// RFID and barcodes come in as a file from the tag encoder (no reader hardware link yet); the issue desk, the door and
// the stock check then accept a scanned tag or barcode.
export default async function LibraryTags({ searchParams }: { searchParams: Promise<{ u?: string }> }) {
  const s = await libScope(await searchParams);
  if (!s.branch) return (<><PageHeader title="Tags and barcodes" /><Section><Empty>No library branch is assigned to you yet.</Empty></Section></>);
  const { data } = await withPeople(s.ldb, s.ldb.schema("ops").from("library_rfid_import").select("id, file_name, rows_total, rows_ok, rows_failed, errors, created_at, by_staff")
    .eq("branch_unit_id", s.branch.id).order("created_at", { ascending: false }).limit(30), [staffLink("by_staff", "by")]);
  const runs = (data ?? []) as any[];
  return (
    <>
      <PageHeader title="Tags and barcodes" sub="Load the tag list from your RFID encoder or barcode printer. Each row links a tag or barcode to a copy of a title." />
      <UnitSwitch units={s.branches} current={s.branch.id} base="/library/rfid" label="Branch" />
      <SectionTabs items={LIB_TABS} at="/library/rfid" qs={s.qs} />
      <Section title="Load a file" desc={`Titles must already be in ${s.branch.name}'s catalogue (by accession number). A tag or barcode can be on one copy only.`}>
        {s.canAct ? <TagImport branch={s.branch.id} /> : <p className="text-[13.5px] text-cx-text-2">Only this branch&apos;s staff load tag files.</p>}
      </Section>
      <div className="mt-4">
        <Section title="Files loaded" flush>
          {!runs.length ? <Empty>No file loaded yet.</Empty> : (
            <Table head={[{ label: "File" }, { label: "When" }, { label: "By" }, { label: "Rows", right: true }, { label: "Saved", right: true }, { label: "Not saved", right: true }]}>
              {runs.map((r) => (
                <tr key={r.id}>
                  <td className={td}>
                    {r.file_name}
                    {r.rows_failed > 0 && (
                      <details className="mt-1 text-[12.5px] text-cx-muted"><summary className="cursor-pointer">Why rows were not saved</summary>
                        <ul className="mt-1 list-disc pl-5">{(r.errors as any[]).slice(0, 50).map((e, i) => <li key={i}>Row {Number(e.row) + 1}: {e.error}{e.accession ? ` (${e.accession})` : ""}</li>)}</ul>
                      </details>
                    )}
                  </td>
                  <td className={td}>{new Date(r.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })} {fmtTime(r.created_at)}</td>
                  <td className={td}>{r.by?.full_name ?? ""}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.rows_total}</td><td className={`${td} text-right tabular-nums`}>{r.rows_ok}</td><td className={`${td} text-right tabular-nums`}>{r.rows_failed}</td>
                </tr>
              ))}
            </Table>
          )}
        </Section>
      </div>
    </>
  );
}
