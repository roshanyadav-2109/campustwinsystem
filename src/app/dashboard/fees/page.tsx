// Fees (desktop), in the new visual language: docs/design/campustwin/visual-language.md.
// The office lands on the counter: find the student, one Collect button, print the receipt in the same dialog.
import { AccessBeacon } from "@/components/access-beacon";
import { isFinance } from "@/lib/roles";
import Link from "@/components/ui/hover-link";
import { Icon } from "@/components/console/icons";
import { getSession, getCurrentYear } from "@/lib/session";
import { higherWords } from "@/i18n/translate";
import { guardTab } from "@/lib/access";
import { numParam, strParam } from "@/lib/utils";
import { getStaffScope } from "@/lib/data/scope";
import { getMyChildren } from "@/lib/data/analytics";
import { chosenChildCookie } from "@/lib/chosen-child-server";
import {
  FeesNotReady, getConcessionTypes, getDues, getFeeLetters, getFeeHeads, getFeeOverview, getFeeStructure, getInstalments, getRecentPayments, getPaymentsOn,
  getStudentBrief, getStudentConcessions, getStudentLedger, searchStudents, getFeeApprovals, getStudentCredit,
  getSponsorShares, getMyDay, getDayCloses, getFeeControls,
} from "@/lib/data/fees";
import { DayCloseCard, FeeControlsCard, HostelRentCard, JoinerBilling, RefundQuoteCard, SponsorShares } from "@/components/fees/fees-more";
import { InstalmentRaise, StudentConcessions } from "@/components/fees/fees-plan";
import { createClient } from "@/lib/supabase/server";
import { CollectButton, FeeApprovals, InvoiceActions, RaiseFeesForm, StudentCredit } from "@/components/fees/fees-office";
import { FamilyFeeLetters, OfficeFeeLetters } from "@/components/fees/fees-letters";
import { CopyNumbersButton, DemandNoticesButton, DuesExcelButton, TuitionCertificateButton } from "@/components/fees/fees-downloads";
import { InvoiceTable, OverviewView, PaymentTable } from "@/components/fees/fees-views";
import { PayOnline } from "@/components/fees/pay-online";
import { SubmitOnChange } from "@/components/fees/submit-on-change";
import { Choice, Empty, Face, Fig, INK, Panel, Split, Tabs, Track, ModeMark, MoneyMark } from "@/components/fees/ui";
import { createClient as createSupabase } from "@/lib/supabase/server";
import { fmtDay, fmtMoney, MODE_LABEL } from "@/components/fees/shared";
import { schoolTodayISO } from "@/lib/data/homework";
import type { Session } from "@/lib/session";
import type { InvoiceView } from "@/components/fees/shared";

type SP = Record<string, string | string[] | undefined>;
const BASE = "/dashboard/fees";

// Office order: the counter first, then the lists it works from, then the year's set-up.
const VIEWS = [
  { key: "collect", label: "Collect", officeOnly: true },
  { key: "dues", label: "Dues", officeOnly: false },
  { key: "receipts", label: "Receipts", officeOnly: false },
  { key: "dayend", label: "Day end", officeOnly: true },
  { key: "overview", label: "Overview", officeOnly: false },
  { key: "raise", label: "Raise fees", officeOnly: true },
  { key: "letters", label: "Fee letters", officeOnly: true },
] as const;
type ViewKey = (typeof VIEWS)[number]["key"];

const CHECK = <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="square" aria-hidden><path d="M4.5 10.5L8.25 14.25L15.5 6.5" /></svg>;

function Title({ sub, action }: { sub?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <header className="mb-4 flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
        <h1 className="ct-h1">Fees</h1>
        {sub && <span className="text-[14px] text-[var(--ct-muted)]">{sub}</span>}
      </div>
      {action && <div className="flex flex-wrap gap-2">{action}</div>}
    </header>
  );
}

function Plain({ title, next }: { title: string; next?: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-[1240px]">
      <Title />
      <section className="ct-card"><Empty title={title} next={next} className="py-14" /></section>
    </div>
  );
}

export default async function FeesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const denied = await guardTab(BASE);
  if (denied) return denied;
  const sp = await searchParams;
  const session = (await getSession())!;

  try {
    if (session.role === "student" || session.role === "guardian") return await ownerScreen(session, sp);
    if (session.seesAll || isFinance(session)) return withBeacon(await adminScreen(session, sp));
  } catch (e) {
    if (!(e instanceof FeesNotReady)) throw e;
    return <Plain title="Fees are being set up" next="Check again later." />;
  }
  return <Plain title="Fees are handled by the office" />;
}

// ---------------------------------------------------------------------------
// Student / guardian: what is due, pay it, and the receipts
// ---------------------------------------------------------------------------
async function ownerScreen(session: Session, sp: SP) {
  const year = await getCurrentYear();
  let studentId = session.studentId;
  let children: { id: number; full_name: string; admission_no: string }[] = [];
  if (session.role === "guardian") {
    children = await getMyChildren();
    // the child in the address, else the one the parent last chose (a payment return has no ?child=)
    const asked = numParam(sp.child) ?? await chosenChildCookie();
    studentId = children.find((c) => c.id === asked)?.id ?? children[0]?.id ?? null;
  }
  const student = studentId && year ? await getStudentBrief(studentId, year.id) : null;
  if (!student) return <Plain title="No fees yet" next="Bills appear here once the office raises them." />;

  const [{ invoices, payments }, letters] = await Promise.all([
    getStudentLedger(student, { includeCancelled: false }),
    session.school.higherEd ? getFeeLetters({ studentId: student.id, limit: 20 }) : Promise.resolve([]),
  ]);
  const totalDue = invoices.reduce((n, i) => n + i.balance, 0);
  const overdue = invoices.filter((i) => i.overdue);
  const overdueAmt = overdue.reduce((n, i) => n + i.balance, 0);
  const { data: gw } = await (await createSupabase()).rpc("online_payment_available" as never);
  const online = ((gw ?? []) as unknown as { provider: string; mode: string }[])[0] ?? null;
  const nextDue = invoices.filter((i) => i.balance > 0).map((i) => i.dueDate).sort()[0];
  const totalPaid = invoices.reduce((n, i) => n + i.paid, 0);
  const billed = invoices.reduce((n, i) => n + i.amount, 0);

  return (
    <div className="mx-auto flex max-w-[1240px] flex-col gap-4">
      <Title sub={[student.name, student.classLabel].filter(Boolean).join(" · ")} />
      {session.role === "guardian" && children.length > 1 && (
        <Choice label="Choose a child" items={children.map((c) => ({ href: `${BASE}?child=${c.id}`, label: c.full_name, active: c.id === student.id }))} />
      )}
      <section className="ct-card flex flex-col divide-y divide-[var(--ct-line)] md:flex-row md:divide-x md:divide-y-0">
        <div className="min-w-0 flex-[1.3] px-5 py-4">
          <div className="ct-mlabel">Due now</div>
          {totalDue > 0 ? (
            <>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <MoneyMark kind={overdueAmt > 0 ? "overdue" : "due"} size={28} />
                <span className={`ct-fig text-[32px] ${overdueAmt > 0 ? "v-bad" : "v-due"}`}>{fmtMoney(totalDue)}</span>
                {overdueAmt > 0 ? <span className="ct-needs">{fmtMoney(overdueAmt)} late</span> : nextDue && <span className="ct-meta">by {fmtDay(nextDue)}</span>}
              </div>
              <div className="ct-meta mt-3">{online ? `Pay online below${online.mode === "test" ? " (test mode, no real money)" : ""}, or at the office` : "Pay at the office or by bank transfer"}</div>
            </>
          ) : (
            <div className="mt-2 flex items-center gap-3">
              <span className="ct-clear is-check">{CHECK}</span>
              <span className="text-[15px] font-semibold">Nothing due</span>
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1 px-5 py-4">
          <div className="flex items-baseline justify-between gap-2"><span className="ct-mlabel">Paid this year</span><span className="ct-meta">{billed > 0 ? `of ${fmtMoney(billed)}` : ""}</span></div>
          <div className="mt-2 flex items-center gap-2"><MoneyMark kind="in" /><span className={`ct-fig text-[24px] ${totalPaid ? "v-in" : "is-zero"}`}>{fmtMoney(totalPaid)}</span></div>
          <Track done={totalPaid} total={billed} className="mt-3" />
        </div>
        <div className="flex min-w-0 flex-col justify-center gap-2 px-5 py-4">
          <span className="ct-meta">Fee certificate (tax)</span>
          <TuitionCertificateButton studentId={student.id} />
        </div>
      </section>
      <Panel icon="fees" title="Bills" className="pb-2">
        <div className="mt-2">
          <InvoiceTable invoices={invoices} empty={<Empty title="No bills yet" next="Bills appear here once the office raises them." />}
            action={online ? (inv) => (inv.balance > 0 ? <PayOnline invoiceId={inv.id} label={`Pay ${fmtMoney(inv.balance)}`} /> : null) : undefined} />
        </div>
      </Panel>
      <Panel title="Payments" meta="Receipts to download" className="pb-2">
        <div className="mt-2"><PaymentTable payments={payments} empty="No payments yet" /></div>
      </Panel>
      {session.school.higherEd && <FamilyFeeLetters studentId={student.id} letters={letters} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Office (full) / principal (read-only)
// ---------------------------------------------------------------------------
async function adminScreen(session: Session, sp: SP) {
  const isOffice = isFinance(session);
  const views = VIEWS.filter((v) => (isOffice || !v.officeOnly) && (v.key !== "letters" || session.school.higherEd));
  const asked = strParam(sp.view);
  // the office opens on the counter; the principal (view only) on the overview
  const view: ViewKey = views.find((v) => v.key === asked)?.key ?? (isOffice ? "collect" : "overview");

  const [year, scope] = await Promise.all([getCurrentYear(), getStaffScope()]);
  const waitingLetters = isOffice && session.school.higherEd ? (await getFeeLetters({ limit: 200 })).filter((l) => l.status === "pending").length : 0;
  const frame = (body: React.ReactNode, action?: React.ReactNode) => (
    <div className="mx-auto max-w-[1240px]">
      <Title sub={[year?.name, isOffice ? null : "View only"].filter(Boolean).join(" · ") || undefined}
        action={action ?? (isOffice && view !== "collect" ? <Link href={`${BASE}?view=collect`} className="ct-btn ct-btn-primary">Collect fee</Link> : undefined)} />
      <Tabs label="Fees sections" items={views.map((v) => ({ href: `${BASE}?view=${v.key}`, label: v.label, active: v.key === view, needs: v.key === "letters" ? waitingLetters : 0 }))} />
      {body}
    </div>
  );
  if (!year) return frame(
    <section className="ct-card"><Empty title="No academic year is open yet" next={<Link href="/dashboard/promotion" className="ct-link">Start the new year</Link>} className="py-14" /></section>,
  );

  if (view === "overview") {
    const canDecide = session.staffRole === "principal" || session.staffRole === "management" || session.accessTypes.includes("finance_head");
    const [data, approvals, controls] = await Promise.all([
      getFeeOverview(year.id, scope.sections), isOffice || canDecide ? getFeeApprovals() : Promise.resolve([]),
      canDecide ? getFeeControls(year.id) : Promise.resolve(null),
    ]);
    return frame(
      <div className="flex flex-col gap-4">
        <FeeApprovals items={approvals} myUid={session.userId} canDecide={canDecide} />
        <OverviewView data={data} yearName={year.name} edition={session.school.edition} />
        {controls && <FeeControlsCard controls={controls} higherEd={session.school.higherEd} />}
      </div>,
    );
  }

  if (view === "raise") {
    const [heads, structure] = await Promise.all([getFeeHeads(), getFeeStructure(year.id)]);
    const active = new Set(heads.filter((h) => h.is_active).map((h) => h.id));
    const classTotals: Record<number, number> = {};
    for (const r of structure) if (active.has(r.fee_head_id)) classTotals[r.class_id] = (classTotals[r.class_id] ?? 0) + r.amount;
    const supabase = await createClient();
    const [instalments, { count: enrolled }, controls] = await Promise.all([
      getInstalments(year.id),
      supabase.from("student_enrollment").select("id", { count: "exact", head: true }).eq("academic_year_id", year.id).neq("status", "transferred"),
      getFeeControls(year.id),
    ]);
    const sections = scope.sections.map((s) => ({ id: s.id, name: s.name, class_id: s.class_id }));
    return frame(
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7"><InstalmentRaise instalments={instalments} classes={scope.classes} sections={sections} enrolled={enrolled ?? 0} /></div>
        <div className="flex flex-col gap-4 lg:col-span-5">
          <RaiseFeesForm classes={scope.classes} classTotals={classTotals} sections={sections} />
          <HostelRentCard controls={controls} />
          <Link href="/dashboard/settings/fees" className="ct-more self-start">Fee heads and amounts<Icon name="chevron-right" size={14} /></Link>
        </div>
      </div>,
    );
  }

  if (view === "collect") {
    const q = (strParam(sp.q) ?? "").slice(0, 60);
    const studentId = numParam(sp.student);
    const [matches, askedStudent] = await Promise.all([
      q && !studentId ? searchStudents(q, year.id) : Promise.resolve([]),
      studentId ? getStudentBrief(studentId, year.id) : Promise.resolve(null),
    ]);
    // one match: open that student straight away instead of a one-line list to tap
    const student = askedStudent ?? (matches.length === 1 ? await getStudentBrief(matches[0].id, year.id) : null);
    const [ledger, granted, types, credit, shares] = student
      ? await Promise.all([getStudentLedger(student, { includeCancelled: true }), getStudentConcessions(student.id, year.id), getConcessionTypes(), getStudentCredit(student.id), getSponsorShares(student.id)])
      : [null, [], [], 0, []];
    const due = ledger ? ledger.invoices.reduce((n, i) => n + i.balance, 0) : 0;

    const search = (
      <form method="get" action={BASE} className="flex max-w-[680px] gap-2" role="search">
        <input type="hidden" name="view" value="collect" />
        <label htmlFor="fee-q" className="sr-only">Student name or admission number</label>
        <span className="relative flex-1">
          <Icon name="search" size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--ct-muted)]" />
          <input id="fee-q" name="q" type="search" defaultValue={student ? "" : q} maxLength={60} placeholder="Student name or admission number"
            autoFocus={!student} autoComplete="off" className="ct-input h-11! w-full pl-11! text-[15px]!" />
        </span>
        <button type="submit" className={`ct-btn h-11! px-5! ${student ? "" : "ct-btn-primary"}`}>Find</button>
      </form>
    );

    if (!student || !ledger) {
      return frame(
        <section className="ct-card p-6">
          <div className="flex items-center gap-2"><Icon name="fees" size={16} className="text-[var(--ct-text-2)]" /><h2 className="text-[14px] font-semibold">Collect a fee</h2></div>
          <div className="mt-4">{search}</div>
          {q ? (
            matches.length === 0 ? (
              <Empty title={`No student found for "${q}"`} next="Try two letters of the name, or the admission number." className="py-10 text-left!" />
            ) : (
              <ul className="mt-4 max-w-[680px]">
                <li className="ct-meta mb-1">{matches.length} students found</li>
                {matches.map((m) => (
                  <li key={m.id}>
                    <Link prefetch={false} href={`${BASE}?view=collect&student=${m.id}`} className="ct-row-link -mx-2 flex items-center gap-3 px-2 py-2">
                      <Face name={m.name} size={32} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14px] font-medium">{m.name}</span>
                        <span className="ct-meta block">{m.classLabel}{m.classLabel && m.admissionNo ? " · " : ""}<span className="ct-code">{m.admissionNo}</span></span>
                      </span>
                      <span className="ct-btn h-7! px-2.5! text-[12.5px]!">Open</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )
          ) : studentId ? (
            <Empty title="Student not found" next="Search again by name or admission number." className="py-10 text-left!" />
          ) : (
            <ol className="mt-6 flex max-w-[680px] flex-wrap gap-x-8 gap-y-3" aria-label="How to collect a fee">
              {["Find the student", "Collect the amount", "Print the receipt"].map((s, i) => (
                <li key={s} className="flex items-center gap-2.5">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--ct-paper-on)] text-[12px] font-semibold text-[var(--ct-text-2)]">{i + 1}</span>
                  <span className="text-[13px] text-[var(--ct-text-2)]">{s}</span>
                </li>
              ))}
            </ol>
          )}
        </section>,
      );
    }

    const live = ledger.invoices.filter((i) => i.status !== "cancelled");
    const billed = live.reduce((n, i) => n + i.amount, 0);
    const paid = live.reduce((n, i) => n + i.paid, 0);
    const late = live.filter((i) => i.overdue && i.balance > 0).reduce((n, i) => n + i.balance, 0);
    return frame(
      <div className="flex flex-col gap-4">
        {search}
        <section className="ct-card p-5">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
            <div className="flex min-w-0 items-center gap-3">
              <Face name={student.name} size={44} />
              <div className="min-w-0">
                <div className="ct-h2 truncate">{student.name}</div>
                <div className="ct-meta mt-0.5">{student.classLabel}{student.classLabel ? " · " : ""}<span className="ct-code">{student.admissionNo}</span></div>
              </div>
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-x-6 gap-y-3">
              <div className="text-right">
                <div className="ct-mlabel">Due now</div>
                <div className="mt-1 flex items-center justify-end gap-2">
                  {late > 0 && <span className="ct-needs">{fmtMoney(late)} late</span>}
                  <Fig value={due} text={fmtMoney(due)} size={30} kind={late > 0 ? "bad" : "due"} money={late > 0 ? "overdue" : "due"} />
                </div>
              </div>
              {due > 0
                ? <CollectButton invoices={ledger.invoices} student={student} loans={session.school.higherEd} />
                : <span className="flex items-center gap-2.5"><span className="ct-clear is-check">{CHECK}</span><span className="text-[15px] font-semibold">Nothing due</span></span>}
            </div>
          </div>
          {billed > 0 && (
            <div className="mt-5 border-t border-[var(--ct-line)] pt-4">
              <div className="flex items-baseline justify-between gap-2"><span className="ct-meta">Paid this year</span><span className="ct-meta tabular-nums">{fmtMoney(paid)} of {fmtMoney(billed)}</span></div>
              <Track done={paid} total={billed} className="mt-2" />
            </div>
          )}
          <StudentCredit studentId={student.id} credit={credit} hasOpen={due > 0} />
        </section>
        <Panel icon="fees" title="Bills" className="pb-2">
          <div className="mt-2">
            <InvoiceTable invoices={ledger.invoices}
              empty={<Empty title="No bills for this student yet" next={<Link href={`${BASE}?view=raise`} className="ct-link">Raise fees</Link>} />}
              action={(inv: InvoiceView) => <InvoiceActions key={inv.id} invoice={inv} loans={session.school.higherEd} student={student} />} />
          </div>
        </Panel>
        <Panel title="Payments" right={<TuitionCertificateButton studentId={student.id} />} className="pb-2">
          <div className="mt-2"><PaymentTable payments={ledger.payments} manage empty="No payments for this student yet" /></div>
        </Panel>
        <div className="grid gap-4 lg:grid-cols-2">
          <StudentConcessions studentId={student.id} granted={granted} types={types} />
          <SponsorShares shares={shares} invoices={ledger.invoices} />
          <JoinerBilling studentId={student.id} />
          {session.school.higherEd && <RefundQuoteCard studentId={student.id} />}
        </div>
      </div>,
    );
  }

  if (view === "dues") {
    const sectionId = scope.sections.find((s) => s.id === numParam(sp.section))?.id ?? null;
    const classId = sectionId ? null : scope.classes.find((c) => c.id === numParam(sp.class))?.id ?? null;
    const ids = sectionId ? [sectionId] : classId ? scope.sections.filter((s) => s.class_id === classId).map((s) => s.id) : null;
    const overBy = [30, 60, 90].includes(numParam(sp.over) ?? 0) ? numParam(sp.over)! : 0;
    const rows = (await getDues(year.id, ids)).filter((r) => r.daysOverdue >= overBy && (overBy === 0 || r.overdue));
    const sec = scope.sections.find((s) => s.id === sectionId);
    const label = sec ? `${sec.class_name}-${sec.name}` : classId ? `Class ${scope.classes.find((c) => c.id === classId)?.name ?? ""}` : higherWords("Whole school", session.school.edition);
    const total = rows.reduce((n, r) => n + r.pending, 0);
    const phones = rows.some((r) => r.parentPhone);
    const age = (lo: number, hi: number) => rows.filter((r) => (lo === 0 ? !r.overdue : r.overdue && r.daysOverdue >= lo && r.daysOverdue <= hi)).reduce((n, r) => n + r.pending, 0);
    const ages = [
      { key: "90", label: "Over 90 days late", value: age(91, Infinity) },
      { key: "31", label: "31–90 days", value: age(31, 90) },
      { key: "1", label: "Up to 30 days", value: age(1, 30) },
      { key: "0", label: "Not late yet", value: age(0, 0) },
    ].map((a, i) => ({ ...a, text: fmtMoney(a.value), color: INK[i] }));
    return frame(
      <div className="flex flex-col gap-4">
        <form method="get" action={BASE} className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="view" value="dues" />
          <SubmitOnChange />
          <label className="flex flex-col"><span className="ct-label mb-1.5">Class</span>
            <select name="class" defaultValue={classId ?? ""} className="ct-select w-40">
              <option value="">All classes</option>
              {scope.classes.map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
            </select>
          </label>
          <label className="flex flex-col"><span className="ct-label mb-1.5">Section</span>
            <select name="section" defaultValue={sectionId ?? ""} className="ct-select w-40">
              <option value="">All sections</option>
              {scope.sections.map((s) => (<option key={s.id} value={s.id}>{s.class_name}-{s.name}</option>))}
            </select>
          </label>
          <label className="flex flex-col"><span className="ct-label mb-1.5">Late by</span>
            <select name="over" defaultValue={overBy || ""} className="ct-select w-44">
              <option value="">Everyone with dues</option>
              <option value="30">More than 30 days</option>
              <option value="60">More than 60 days</option>
              <option value="90">More than 90 days</option>
            </select>
          </label>
          <button type="submit" className="ct-btn ct-btn-quiet">Show</button>
        </form>

        <section className="ct-card flex flex-col divide-y divide-[var(--ct-line)] md:flex-row md:divide-x md:divide-y-0">
          <div className="min-w-0 flex-1 px-5 py-4">
            <div className="ct-mlabel">To collect, {label}</div>
            <div className="mt-2 flex items-center gap-3">
              <Fig value={total} text={fmtMoney(total)} size={32} kind="due" money="due" />
              <span className="ct-meta">{rows.length} {rows.length === 1 ? "student" : "students"}</span>
            </div>
          </div>
          <div className="min-w-0 flex-[1.4] px-5 py-4">
            <div className="ct-meta mb-3">How late</div>
            {total > 0 ? <Split label="Dues by how late" parts={ages} /> : <div className="ct-split" />}
          </div>
        </section>

        <Panel title="Students with dues" meta={label} className="pb-2"
          right={rows.length > 0 && <><CopyNumbersButton rows={rows} /><DemandNoticesButton rows={rows} label={`${label} ${year.name}`} /><DuesExcelButton rows={rows} label={`${label} ${year.name}`} /></>}>
          {rows.length === 0 ? (
            <div className="flex items-center gap-3 py-8">
              <span className="ct-clear is-check">{CHECK}</span>
              <div><div className="text-[15px] font-semibold">No dues here</div><div className="ct-meta">Everyone in {label} has paid what is due.</div></div>
            </div>
          ) : (
            <div className="mt-2 overflow-x-auto">
              <table className="ct-table min-w-[760px]">
                <thead><tr>
                  <th>Student</th><th>Admission no.</th><th>Class</th>
                  <th className="text-right">Bills</th><th className="text-right">To collect</th><th className="pl-2">Oldest due</th>
                  {phones && <th>Parent phone</th>}
                  {isOffice && <th><span className="sr-only">Actions</span></th>}
                </tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.studentId}>
                      <td>
                        <span className="flex items-center gap-3">
                          <Face name={r.name} size={28} />
                          {isOffice
                            ? <Link prefetch={false} href={`${BASE}?view=collect&student=${r.studentId}`} className="font-medium hover:underline">{r.name}</Link>
                            : <span className="font-medium">{r.name}</span>}
                        </span>
                      </td>
                      <td className="ct-code">{r.admissionNo}</td>
                      <td className="text-[var(--ct-text-2)]">{r.classLabel}</td>
                      <td className="text-right tabular-nums text-[var(--ct-text-2)]">{r.invoices}</td>
                      <td className="text-right font-semibold tabular-nums">{fmtMoney(r.pending)}</td>
                      <td className="whitespace-nowrap pl-2 tabular-nums">
                        <span className="text-[var(--ct-text-2)]">{fmtDay(r.oldestDue)}</span>
                        {r.overdue && <span className="ct-needs ml-2">{r.daysOverdue} {r.daysOverdue === 1 ? "day" : "days"} late</span>}
                      </td>
                      {phones && (
                        <td className="whitespace-nowrap tabular-nums">
                          {r.parentPhone ? <a href={`tel:${r.parentPhone.replace(/[^\d+]/g, "")}`} className="ct-link">{r.parentPhone}</a> : <span className="text-[var(--ct-faint)]">—</span>}
                        </td>
                      )}
                      {isOffice && (
                        <td className="pr-0! text-right">
                          <span className="ct-row-actions"><Link prefetch={false} href={`${BASE}?view=collect&student=${r.studentId}`} className="ct-btn h-7! px-2.5! text-[12.5px]!">Collect</Link></span>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>,
    );
  }

  if (view === "letters") return frame(<OfficeFeeLetters letters={await getFeeLetters({ limit: 200 })} />);

  // Day end: what the counter took on a day, by mode, to tally the cash box before closing
  if (view === "dayend") {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(strParam(sp.day) ?? "") ? strParam(sp.day)! : schoolTodayISO();
    const isToday = day === schoolTodayISO();
    const canReopen = session.staffRole === "principal" || session.staffRole === "management" || session.accessTypes.includes("finance_head");
    const [rows, mine, closes] = await Promise.all([getPaymentsOn(day), getMyDay(day), getDayCloses(day)]);
    const by = new Map<string, { n: number; inAmt: number; outAmt: number }>();
    for (const r of rows) {
      const m = by.get(r.mode) ?? { n: 0, inAmt: 0, outAmt: 0 };
      m.n += 1; if (r.isRefund) m.outAmt += r.amount; else m.inAmt += r.amount;
      by.set(r.mode, m);
    }
    const totalIn = rows.filter((r) => !r.isRefund).reduce((a, r) => a + r.amount, 0);
    const totalOut = rows.filter((r) => r.isRefund).reduce((a, r) => a + r.amount, 0);
    const modes = [...by.entries()].sort((a, b) => (b[1].inAmt - b[1].outAmt) - (a[1].inAmt - a[1].outAmt));
    const cash = by.get("cash");
    return frame(
      <div className="flex flex-col gap-4">
        <section className="ct-card p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="ct-mlabel">{isToday ? "Taken today" : `Taken on ${fmtDay(day)}`}</div>
              <div className="mt-2 flex items-center gap-3">
                <Fig value={totalIn - totalOut} text={fmtMoney(totalIn - totalOut)} size={32} kind="in" money="in" />
                <span className="ct-meta">{rows.length} {rows.length === 1 ? "receipt" : "receipts"}{totalOut ? ` · ${fmtMoney(totalOut)} refunded` : ""}</span>
              </div>
            </div>
            <form className="flex items-end gap-2">
              <input type="hidden" name="view" value="dayend" />
              <label className="flex flex-col"><span className="ct-label mb-1.5">Day</span>
                <input type="date" name="day" defaultValue={day} max={schoolTodayISO()} className="ct-input" /></label>
              <button className="ct-btn">Show</button>
            </form>
          </div>
          {rows.length === 0 ? (
            <Empty title={isToday ? "Nothing collected yet today" : "Nothing collected this day"} next={<Link href={`${BASE}?view=collect`} className="ct-link">Collect a fee</Link>} />
          ) : (
            <div className="mt-5 grid gap-6 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <div className="ct-meta mb-3">By mode</div>
                <Split label="Taken by mode" parts={modes.map(([mode, m], i) => ({
                  key: mode, label: MODE_LABEL[mode as keyof typeof MODE_LABEL] ?? mode, value: m.inAmt - m.outAmt, text: fmtMoney(m.inAmt - m.outAmt), color: INK[Math.min(i, INK.length - 1)],
                }))} />
                {cash && <div className="mt-4 flex items-center gap-2 rounded-[8px] bg-[var(--ct-sunk)] px-3 py-2.5 text-[13px]">
                  <Icon name="info" size={16} className="text-[var(--ct-muted)]" />Cash box should hold <span className="font-semibold tabular-nums">{fmtMoney(cash.inAmt - cash.outAmt)}</span>
                </div>}
              </div>
              <div className="overflow-x-auto lg:col-span-7">
                <table className="ct-table text-[13px]!">
                  <thead><tr><th>Mode</th><th className="text-right">Receipts</th><th className="text-right">Received</th><th className="text-right">Refunded</th><th className="text-right pr-0!">Net</th></tr></thead>
                  <tbody>
                    {modes.map(([mode, m]) => (
                      <tr key={mode}>
                        <td><span className="inline-flex items-center gap-2.5"><ModeMark mode={mode} />{MODE_LABEL[mode as keyof typeof MODE_LABEL] ?? mode}</span></td>
                        <td className="text-right tabular-nums text-[var(--ct-text-2)]">{m.n}</td>
                        <td className="text-right font-semibold tabular-nums text-[var(--ct-ok)]">{fmtMoney(m.inAmt)}</td>
                        <td className={`text-right tabular-nums ${m.outAmt ? "font-semibold text-[var(--ct-bad)]" : "text-[var(--ct-faint)]"}`}>{m.outAmt ? fmtMoney(m.outAmt) : "—"}</td>
                        <td className="pr-0! text-right font-semibold tabular-nums">{fmtMoney(m.inAmt - m.outAmt)}</td>
                      </tr>
                    ))}
                    <tr className="font-semibold">
                      <td>Total</td><td className="text-right tabular-nums">{rows.length}</td><td className="text-right tabular-nums">{fmtMoney(totalIn)}</td>
                      <td className="text-right tabular-nums">{totalOut ? fmtMoney(totalOut) : "—"}</td><td className="pr-0! text-right tabular-nums">{fmtMoney(totalIn - totalOut)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
        <DayCloseCard mine={mine} closes={closes} canReopen={canReopen} />
        {rows.length > 0 && (
          <Panel title="Receipts" meta={fmtDay(day)} className="pb-2">
            <div className="mt-2"><PaymentTable payments={rows} showStudent empty="" studentHref={(id) => `${BASE}?view=collect&student=${id}`} /></div>
          </Panel>
        )}
      </div>,
    );
  }

  // Receipts
  const payments = await getRecentPayments(200);
  return frame(
    <Panel icon="fees" title="Receipts" meta="Latest 200 payments and refunds" className="pb-2">
      <div className="mt-2">
        <PaymentTable payments={payments} showStudent
          empty={<Empty title="No receipts yet" next={isOffice ? <Link href={`${BASE}?view=collect`} className="ct-link">Collect the first fee</Link> : undefined} />}
          studentHref={isOffice ? (id) => `${BASE}?view=collect&student=${id}` : undefined} />
      </div>
    </Panel>,
  );
}

// the office opening the fee ledger is recorded in the access log (0250)
function withBeacon(screen: React.ReactNode) {
  return <><AccessBeacon entity="Fee ledger" />{screen}</>;
}
