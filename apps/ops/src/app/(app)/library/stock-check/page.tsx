/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { libScope, LIB_TABS } from "@/lib/library/data";
import { UnitSwitch, SectionTabs } from "@/lib/library/ui";
import { ActBtn } from "@/lib/library/buttons";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { fmtDate } from "@/lib/format";
import { checkStart, checkClose } from "../actions";
import { CheckClient } from "./check-client";
import { withPeople, staffLink } from "@/lib/attach-people";

export const metadata = { title: "Stock check" };

// Stock verification: copies with a barcode or tag that are neither seen on the shelf nor out on loan are missing.
export default async function LibraryStockCheck({ searchParams }: { searchParams: Promise<{ u?: string; c?: string }> }) {
  const sp = await searchParams;
  const s = await libScope(sp);
  if (!s.branch) return (<><PageHeader title="Stock check" /><Section><Empty>No library branch is assigned to you yet.</Empty></Section></>);
  const { data } = await withPeople(s.ldb, s.ldb.schema("ops").from("library_stock_check").select("id, started_at, closed_at, note, copies_expected, copies_seen, copies_missing, by_staff")
    .eq("branch_unit_id", s.branch.id).order("started_at", { ascending: false }).limit(20), [staffLink("by_staff", "by")]);
  const checks = (data ?? []) as any[];
  const open = checks.find((c) => !c.closed_at) ?? null;
  const showId = Number(sp.c) || open?.id || null;
  const shown = checks.find((c) => c.id === showId) ?? null;
  const [seen, missing] = shown ? await Promise.all([
    s.ldb.schema("ops").from("library_stock_seen").select("copy_id", { count: "exact", head: true }).eq("check_id", shown.id),
    s.ldb.rpc("ops_lib_check_missing", { p_check: shown.id }),
  ]) : [null, null];
  const miss = (missing?.data ?? []) as any[];
  const canMarkLost = s.isBranchHead || s.isHead;
  return (
    <>
      <PageHeader title="Stock check" sub="Scan every copy on the shelves. Copies with a barcode or tag that were neither seen nor out on loan are listed as missing." />
      <UnitSwitch units={s.branches} current={s.branch.id} base="/library/stock-check" label="Branch" />
      <SectionTabs items={LIB_TABS} at="/library/stock-check" qs={s.qs} />
      {open && s.canAct ? (
        <Section phone title={`Stock check started ${fmtDate(String(open.started_at).slice(0, 10))}`} desc={`${seen?.count ?? 0} of ${open.copies_expected} copies seen so far.`}>
          <CheckClient check={open.id} />
          <div className="mt-4 flex flex-wrap gap-2">
            <ActBtn action={checkClose} fields={{ check: open.id, lost: "0" }} label="Close the check" confirm="Close this stock check? Missing copies stay listed in the report." />
            {canMarkLost && <ActBtn action={checkClose} fields={{ check: open.id, lost: "1" }} label="Close and mark missing copies lost" confirm="Mark every missing copy as lost?" />}
          </div>
        </Section>
      ) : s.canAct ? (
        <Section title="Start a stock check">
          <ActionForm action={checkStart} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="branch" value={s.branch.id} />
            <div className="min-w-0 flex-1"><label className={labelCls} htmlFor="note">Note (optional)</label><input id="note" name="note" maxLength={200} placeholder="Annual check, shelves A to F" className={inputCls} /></div>
            <Submit className={btnPrimary}>Start</Submit>
          </ActionForm>
        </Section>
      ) : null}

      {shown && (
        <div className="mt-4">
          <Section flush title={`Missing (${miss.length})`} desc={shown.closed_at ? `Check closed ${fmtDate(String(shown.closed_at).slice(0, 10))}: ${shown.copies_seen} seen, ${shown.copies_missing} missing.` : "So far (the check is still open)."}>
            {!miss.length ? <Empty>Nothing missing.</Empty> : (
              <Table head={[{ label: "Title" }, { label: "Accession" }, { label: "Copy", right: true }, { label: "Barcode / tag" }, { label: "Shelf" }]}>
                {miss.map((m) => (
                  <tr key={m.copy_id}>
                    <td className={td}>{m.title}</td><td className={td}>{m.accession_no}</td><td className={`${td} text-right`}>{m.copy_no}</td>
                    <td className={`${td} font-mono text-[12.5px]`}>{m.barcode ?? m.rfid_tag ?? ""}</td><td className={td}>{m.shelf ?? "—"}</td>
                  </tr>
                ))}
              </Table>
            )}
          </Section>
        </div>
      )}

      <div className="mt-4">
        <Section flush title="Earlier checks">
          {!checks.length ? <Empty>No stock check yet.</Empty> : (
            <Table head={[{ label: "Started" }, { label: "Closed" }, { label: "By" }, { label: "Copies", right: true }, { label: "Seen", right: true }, { label: "Missing", right: true }, { label: "" }]}>
              {checks.map((c) => (
                <tr key={c.id}>
                  <td className={td}>{fmtDate(String(c.started_at).slice(0, 10))}{c.note ? <span className="ml-1 text-[12.5px] text-cx-muted">{c.note}</span> : null}</td>
                  <td className={td}>{c.closed_at ? fmtDate(String(c.closed_at).slice(0, 10)) : "open"}</td>
                  <td className={td}>{c.by?.full_name ?? ""}</td>
                  <td className={`${td} text-right tabular-nums`}>{c.copies_expected}</td><td className={`${td} text-right tabular-nums`}>{c.copies_seen ?? "—"}</td><td className={`${td} text-right tabular-nums`}>{c.copies_missing ?? "—"}</td>
                  <td className={`${td} text-right`}><Link className={btnGhost} href={`/library/stock-check${s.qs}&c=${c.id}`}>Report</Link></td>
                </tr>
              ))}
            </Table>
          )}
        </Section>
      </div>
    </>
  );
}
