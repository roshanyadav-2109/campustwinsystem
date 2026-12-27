/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { libScope, loans } from "@/lib/library/data";
import { UnitSwitch, money } from "@/lib/library/ui";
import { PageHeader, Section, Empty, Table, td, Kpi, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { Bars, Card, ShareBar, LATE, MARK } from "@/components/charts";
import { ActionForm, Submit } from "@/components/action-form";
import { fmtDate } from "@/lib/format";
import { saveRule, clearRule } from "./actions";

export const metadata = { title: "Library" };

// Library overview for the chosen branch: today's numbers, overdue books and the loan rules.
export default async function LibraryHome({ searchParams }: { searchParams: Promise<{ u?: string }> }) {
  const s = await libScope(await searchParams);
  if (!s.branch) {
    return (
      <>
        <PageHeader title="Library" />
        <Section><Empty>No branch yet. Ask the office to add you under Units.</Empty></Section>
      </>
    );
  }
  const b = s.branch;
  const [sum, overdue, ruleB, ruleC, own] = await Promise.all([
    s.ldb.rpc("ops_lib_summary", { p_branch: b.id }),
    loans(s.ldb, b.id, "overdue"),
    s.ldb.rpc("ops_lib_rule_of", { p_branch: b.id }),
    s.ldb.schema("ops").from("library_rule").select("loan_days_student, loan_days_staff, max_books_student, max_books_staff, fine_per_day, fine_cap, renewals_max").is("branch_unit_id", null).limit(1),
    s.ldb.schema("ops").from("library_rule").select("id").eq("branch_unit_id", b.id).limit(1),
  ]);
  const k = (sum.data ?? {}) as Record<string, number>;
  const rule = ((ruleB.data ?? []) as any[])[0] ?? {};
  const hasOwn = !!own.data?.length;
  const canRule = s.isBranchHead || s.isHead;
  const campus = ((ruleC.data ?? []) as any[])[0] ?? { loan_days_student: 14, max_books_student: 2, loan_days_staff: 30, max_books_staff: 5, fine_per_day: 2, fine_cap: null, renewals_max: 1 };
  return (
    <>
      <PageHeader title="Library" />
      <UnitSwitch units={s.branches} current={b.id} base="/library" label="Branch" />
      <div className="mb-6 grid items-start gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card title="Books out on loan" href={`/library/loans${s.qs}`}>
          <ShareBar label="Books out" parts={[
            { label: "In time", v: Math.max(0, (k.out ?? 0) - (k.overdue ?? 0)), color: MARK, href: `/library/loans${s.qs}` },
            { label: "Late", v: k.overdue ?? 0, color: LATE, href: `/library/loans${s.qs}&v=overdue` },
          ]} />
        </Card>
        <Card title="Today">
          <Bars label="Today" rows={[{ label: "Lent", v: k.issued_today ?? 0 }, { label: "Back", v: k.returned_today ?? 0 }, { label: "Visits", v: k.visits_today ?? 0, href: `/library/door${s.qs}` }, { label: "Inside now", v: k.inside ?? 0, href: `/library/door${s.qs}` }]} />
        </Card>
        <Card title="Reservations" href={`/library/holds${s.qs}`}>
          <Bars label="Reservations" rows={[{ label: "Ready to collect", v: k.holds_ready ?? 0 }, { label: "Waiting", v: k.holds_waiting ?? 0 }]} />
        </Card>
        <Kpi label="Fines not paid" value={money(k.fines_due)} href={`/library/loans${s.qs}`} />
      </div>

      <Section title="Overdue" desc="The fine is worked out when the book comes back." flush
        right={<Link href={`/library/loans${s.qs}&v=overdue`} className={btnGhost}>All loans</Link>}>
        {overdue.length ? (
          <Table head={[{ label: "Book" }, { label: "Member" }, { label: "Due" }, { label: "Days late", right: true }]}>
            {overdue.slice(0, 25).map((l) => (
              <tr key={l.id}>
                <td className={td}><span className="font-medium text-cx-text">{l.title}</span> <span className="text-[12.5px] text-cx-muted">{l.accession_no}{l.copy_no ? `, copy ${l.copy_no}` : ""}</span></td>
                <td className={td}>{l.member_name} <span className="text-[12.5px] text-cx-muted">{l.member_detail}</span></td>
                <td className={td}>{fmtDate(l.due_on)}</td>
                <td className={`${td} tabular-nums`}>{l.days_late}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Nothing overdue.</Empty>}
      </Section>

      <div className="mt-4">
        <Section title="Loan rules" desc={hasOwn ? "Own rules for this branch." : ruleC.data?.length ? "Campus rules." : "Default rules."}>
          <p className="mb-3 text-[13.5px] text-cx-text-2">
            Students: {rule.loan_days_student} days, up to {rule.max_books_student} books. Staff: {rule.loan_days_staff} days, up to {rule.max_books_staff} books.
            Fine {money(rule.fine_per_day)} a day{rule.fine_cap != null ? `, at most ${money(rule.fine_cap)} a book` : ""}. Renewals: {rule.renewals_max}.
          </p>
          {canRule && (
            <ActionForm action={saveRule} className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(130px,1fr))]">
              <input type="hidden" name="branch" value={b.id} />
              {([["ls", "Student loan days", rule.loan_days_student], ["ms", "Student books", rule.max_books_student], ["lf", "Staff loan days", rule.loan_days_staff],
                 ["mf", "Staff books", rule.max_books_staff], ["fine", "Fine a day (₹)", rule.fine_per_day], ["cap", "Fine limit (₹)", rule.fine_cap ?? ""], ["ren", "Renewals", rule.renewals_max]] as const)
                .map(([n, l, v]) => (
                  <div key={n}><label className={labelCls} htmlFor={`r-${n}`}>{l}</label><input id={`r-${n}`} name={n} required={n !== "cap"} defaultValue={String(v ?? "")} inputMode="decimal" className={inputCls} /></div>
                ))}
              <div className="flex items-end gap-2"><Submit className={btnPrimary}>Save for {b.name}</Submit></div>
            </ActionForm>
          )}
          {canRule && hasOwn && (
            <ActionForm action={clearRule} className="mt-2">
              <input type="hidden" name="branch" value={b.id} />
              <Submit className={btnGhost}>Use the campus rules instead</Submit>
            </ActionForm>
          )}
          {s.isHead && (
            <details className="mt-4">
              <summary className="cursor-pointer text-[13px] text-cx-link">Campus rules (every branch without its own)</summary>
              <ActionForm action={saveRule} className="mt-3 grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(130px,1fr))]">
                <input type="hidden" name="branch" value="" />
                {([["ls", "Student loan days", campus.loan_days_student], ["ms", "Student books", campus.max_books_student], ["lf", "Staff loan days", campus.loan_days_staff],
                   ["mf", "Staff books", campus.max_books_staff], ["fine", "Fine a day (₹)", campus.fine_per_day], ["cap", "Fine limit (₹)", campus.fine_cap ?? ""], ["ren", "Renewals", campus.renewals_max]] as const)
                  .map(([n, l, v]) => (
                    <div key={n}><label className={labelCls} htmlFor={`c-${n}`}>{l}</label><input id={`c-${n}`} name={n} required={n !== "cap"} defaultValue={String(v)} inputMode="decimal" className={inputCls} /></div>
                  ))}
                <div className="flex items-end"><Submit className={btnPrimary}>Save campus rules</Submit></div>
              </ActionForm>
            </details>
          )}
        </Section>
      </div>
    </>
  );
}
