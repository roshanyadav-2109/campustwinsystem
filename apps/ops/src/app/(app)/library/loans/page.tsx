import Link from "next/link";
import { libScope, loans, LIB_TABS } from "@/lib/library/data";
import { UnitSwitch, SectionTabs, money } from "@/lib/library/ui";
import { ActBtn } from "@/lib/library/buttons";
import { PageHeader, Section, Empty, Table, td, inputCls, btnGhost, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { fmtDate } from "@/lib/format";
import { returnLoan, renewLoan, settleFine, lostLoan } from "../actions";

export const metadata = { title: "Loans and fines" };

const VIEWS = [["open", "Out now"], ["overdue", "Overdue"], ["fines", "Fines to collect"], ["returned", "Returned (60 days)"]] as const;

export default async function LibraryLoans({ searchParams }: { searchParams: Promise<{ u?: string; v?: string }> }) {
  const sp = await searchParams;
  const s = await libScope(sp);
  const view = VIEWS.find(([k]) => k === sp.v)?.[0] ?? "open";
  const rows = s.branch ? await loans(s.ldb, s.branch.id, view) : [];
  const canWaive = s.isBranchHead || s.isHead;
  return (
    <>
      <PageHeader title="Loans and fines" sub="Take back books without a tag, renew a loan, record a lost book (late fine plus the replacement cost), collect or waive a fine." />
      <UnitSwitch units={s.branches} current={s.branch?.id ?? null} base="/library/loans" label="Branch" />
      <SectionTabs items={LIB_TABS} at="/library/loans" qs={s.qs} />
      <div className="mb-3 flex flex-wrap gap-1.5">
        {VIEWS.map(([k, l]) => (
          <Link key={k} href={`/library/loans${s.qs}${s.qs ? "&" : "?"}v=${k}`} aria-current={view === k ? "page" : undefined}
            className={`rounded-md border px-2.5 py-1 text-[13px] ${view === k ? "border-cx-text bg-cx-text text-white" : "border-cx-line-strong bg-cx-card text-cx-text-2"}`}>{l}</Link>
        ))}
      </div>
      <Section flush>
        {!rows.length ? <Empty>Nothing here.</Empty> : (
          <Table head={[{ label: "Book" }, { label: "Member" }, { label: "Lent" }, { label: view === "returned" ? "Returned" : "Due" }, { label: view === "fines" || view === "returned" ? "Fine" : "Late", right: true }, { label: "" }]}>
            {rows.map((l) => (
              <tr key={l.id}>
                <td className={td}><span className="font-medium text-cx-text">{l.title}</span> <span className="text-[12.5px] text-cx-muted">{l.accession_no}{l.copy_no ? ` · copy ${l.copy_no}` : ""}</span></td>
                <td className={td}>{l.member_name} <span className="text-[12.5px] text-cx-muted">{l.member_detail}</span></td>
                <td className={td}>{fmtDate(l.issued_on)}</td>
                <td className={td}>{fmtDate(view === "returned" ? l.returned_on : l.due_on)}{l.renewals > 0 && view !== "returned" ? <span className="text-[12.5px] text-cx-muted"> · renewed</span> : null}</td>
                <td className={`${td} text-right tabular-nums`}>
                  {view === "fines" || view === "returned"
                    ? (l.fine_amount > 0 ? (l.fine_paid ? <Status tone="off">{money(l.fine_amount)} {l.fine_waived ? "waived" : "paid"}</Status> : <Status tone="bad">{money(l.fine_amount)}</Status>) : "—")
                    : (l.days_late > 0 ? <Status tone="bad">{l.days_late} days</Status> : "—")}
                </td>
                <td className={`${td} whitespace-nowrap text-right`}>
                  {s.canAct && !l.returned_on && (
                    <span className="inline-flex gap-1.5">
                      <ActBtn action={returnLoan} fields={{ issue: l.id }} label="Take back" />
                      {l.days_late === 0 && <ActBtn action={renewLoan} fields={{ issue: l.id }} label="Renew" />}
                      <ActionForm action={lostLoan} className="inline-flex gap-1">
                        <input type="hidden" name="issue" value={l.id} />
                        <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Replacement cost of the lost book <input name="charge" inputMode="decimal" required placeholder="₹ to replace" aria-label="Replacement cost of the lost book" className={`${inputCls} !w-28`} /></label>
                        <Submit className={btnGhost}>Lost</Submit>
                      </ActionForm>
                    </span>
                  )}
                  {s.canAct && view === "fines" && (
                    <span className="inline-flex flex-wrap justify-end gap-1.5">
                      <ActionForm action={settleFine} className="inline-flex gap-1">
                        <input type="hidden" name="issue" value={l.id} /><input type="hidden" name="act" value="paid" />
                        <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Amount received <input name="amount" inputMode="decimal" required placeholder="₹ received" aria-label="Amount received" className={`${inputCls} !w-28`} /></label>
                        <Submit className={btnGhost}>Paid</Submit>
                      </ActionForm>
                      {canWaive && (
                        <ActionForm action={settleFine} className="inline-flex gap-1">
                          <input type="hidden" name="issue" value={l.id} /><input type="hidden" name="act" value="waived" />
                          <input name="note" placeholder="Why waived" maxLength={200} aria-label="Why the fine is waived" className={`${inputCls} !w-36`} />
                          <Submit className={btnGhost}>Waive</Submit>
                        </ActionForm>
                      )}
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
