/* eslint-disable @typescript-eslint/no-explicit-any */
import { libScope, LIB_TABS } from "@/lib/library/data";
import { UnitSwitch, SectionTabs } from "@/lib/library/ui";
import { ActBtn } from "@/lib/library/buttons";
import { PageHeader, Section, Empty, Table, td, Status } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { holdAction } from "../actions";

export const metadata = { title: "Reservations" };

// Students reserve a book in CampusTwin when every copy is out. When a copy comes back, the first in line is told and
// the copy is kept for 3 days. Lending the book to that student at the desk closes the reservation by itself.
export default async function LibraryHolds({ searchParams }: { searchParams: Promise<{ u?: string }> }) {
  const s = await libScope(await searchParams);
  const { data } = s.branch ? await s.ldb.rpc("ops_lib_holds", { p_branch: s.branch.id }) : { data: [] };
  const rows = (data ?? []) as any[];
  return (
    <>
      <PageHeader title="Reservations" sub="Ready: a copy is kept aside for the student for 3 days. Waiting: in line for the next copy back." />
      <UnitSwitch units={s.branches} current={s.branch?.id ?? null} base="/library/holds" label="Branch" />
      <SectionTabs items={LIB_TABS} at="/library/holds" qs={s.qs} />
      <Section flush>
        {!rows.length ? <Empty>No reservations at this branch.</Empty> : (
          <Table head={[{ label: "Book" }, { label: "Student" }, { label: "Status" }, { label: "Asked on" }, { label: "" }]}>
            {rows.map((h) => (
              <tr key={h.id}>
                <td className={td}><span className="font-medium text-cx-text">{h.title}</span> <span className="text-[12.5px] text-cx-muted">{h.accession_no}</span></td>
                <td className={td}>{h.student_name} <span className="text-[12.5px] text-cx-muted">Adm. no {h.admission_no}</span></td>
                <td className={td}>{h.status === "ready"
                  ? <Status tone="ok">Ready since {fmtDate(String(h.ready_at).slice(0, 10))}</Status>
                  : <Status tone="warn">Waiting, number {h.place} in line</Status>}</td>
                <td className={td}>{fmtDate(String(h.created_at).slice(0, 10))}</td>
                <td className={`${td} whitespace-nowrap text-right`}>
                  {s.canAct && (
                    <span className="inline-flex gap-1.5">
                      {h.status === "ready" && <ActBtn action={holdAction} fields={{ hold: h.id, act: "collected" }} label="Handed over" confirm="Mark this reservation as handed over? Lend the book at the desk so it is recorded as a loan." />}
                      <ActBtn action={holdAction} fields={{ hold: h.id, act: "cancelled" }} label="Cancel" quiet confirm="Cancel this reservation?" />
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
    </>
  );
}
