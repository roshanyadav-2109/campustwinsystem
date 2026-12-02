import { AccessBeacon } from "@/components/access-beacon";
import { isFinance } from "@/lib/roles";
import Link from "@/components/ui/hover-link";
import { getSession, getCurrentYear } from "@/lib/session";
import { higherWords } from "@/i18n/translate";
import { guardTab } from "@/lib/access";
import { numParam, strParam } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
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
import { FeeApprovals, InvoiceActions, PayBills, RaiseFeesForm, StudentCredit } from "@/components/fees/fees-office";
import { FamilyFeeLetters, OfficeFeeLetters } from "@/components/fees/fees-letters";
import { CopyNumbersButton, DemandNoticesButton, DuesExcelButton, TuitionCertificateButton } from "@/components/fees/fees-downloads";
import { InvoiceTable, OverviewView, PaymentTable, SegLinks, Stat } from "@/components/fees/fees-views";
import { PayOnline } from "@/components/fees/pay-online";
import { SubmitOnChange } from "@/components/fees/submit-on-change";
import { createClient as createSupabase } from "@/lib/supabase/server";
import { TD, TD_R, TH, TH_R, fmtDay, fmtMoney, MODE_LABEL } from "@/components/fees/shared";
import { schoolTodayISO } from "@/lib/data/homework";
import type { Session } from "@/lib/session";

type SP = Record<string, string | string[] | undefined>;
const BASE = "/dashboard/fees";

const VIEWS = [
  { key: "overview", label: "Overview", officeOnly: false },
  { key: "raise", label: "Raise fees", officeOnly: true },
  { key: "collect", label: "Collect", officeOnly: true },
  { key: "dues", label: "Dues list", officeOnly: false },
  { key: "receipts", label: "Receipts", officeOnly: false },
  { key: "dayend", label: "Day-end", officeOnly: true },
  { key: "letters", label: "Fee letters", officeOnly: true },
] as const;
type ViewKey = (typeof VIEWS)[number]["key"];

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
    return (
      <div>
        <PageHeader title="Fees" />
        <EmptyState art="maintenance" title="Fees are being set up" hint="This page will be ready shortly. Please check again later." />
      </div>
    );
  }
  return (
    <div>
      <PageHeader title="Fees" />
      <EmptyState art="no-access" title="Fees are handled by the office" />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Student / guardian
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
  if (!student) return (<div><PageHeader title="Fees" /><EmptyState title="Nothing to show yet" /></div>);

  const [{ invoices, payments }, letters] = await Promise.all([
    getStudentLedger(student, { includeCancelled: false }),
    session.school.higherEd ? getFeeLetters({ studentId: student.id, limit: 20 }) : Promise.resolve([]),
  ]);
  const totalDue = invoices.reduce((n, i) => n + i.balance, 0);
  const overdue = invoices.filter((i) => i.overdue);
  const { data: gw } = await (await createSupabase()).rpc("online_payment_available" as never);
  const online = ((gw ?? []) as unknown as { provider: string; mode: string }[])[0] ?? null;
  const nextDue = invoices.filter((i) => i.balance > 0).map((i) => i.dueDate).sort()[0];
  const totalPaid = invoices.reduce((n, i) => n + i.paid, 0);

  return (
    <div>
      <PageHeader title="Fees" description={[student.name, student.classLabel].filter(Boolean).join(", ")} />
      {session.role === "guardian" && children.length > 1 && (
        <SegLinks label="Choose a child"
          items={children.map((c) => ({ href: `${BASE}?child=${c.id}`, label: c.full_name, active: c.id === student.id }))} />
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Total due" value={fmtMoney(totalDue)}
          note={totalDue > 0 ? (nextDue ? `Earliest due date ${fmtDay(nextDue)}` : undefined) : "Nothing to pay right now"} />
        <Stat label="Overdue" value={fmtMoney(overdue.reduce((n, i) => n + i.balance, 0))}
          note={overdue.length ? `${overdue.length} ${overdue.length === 1 ? "invoice is" : "invoices are"} past the due date` : "Nothing is past its due date"} />
        <Stat label="Paid so far" value={fmtMoney(totalPaid)} />
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-sm border border-hair bg-panel px-3 py-2">
        <p className="text-[13px] text-ink-700">{online ? `Pay online below${online.mode === "test" ? " (online payment is being tested: no real money)" : ""}, or at the office. Receipts appear here.` : "Pay at the office or by bank transfer. Your receipt appears here once the office records it."}</p>
        <TuitionCertificateButton studentId={student.id} />
      </div>
      <div className="mt-5 space-y-5">
        <Card>
          <CardHeader title="Invoices" />
          <CardBody><InvoiceTable invoices={invoices} action={online ? (inv) => (inv.balance > 0 ? <PayOnline invoiceId={inv.id} label={`Pay ${fmtMoney(inv.balance)}`} /> : null) : undefined} /></CardBody>
        </Card>
        <Card>
          <CardHeader title="Payment history" />
          <CardBody><PaymentTable payments={payments} empty="No payments have been recorded yet." /></CardBody>
        </Card>
        {session.school.higherEd && <FamilyFeeLetters studentId={student.id} letters={letters} />}
      </div>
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
  const view: ViewKey = views.find((v) => v.key === asked)?.key ?? "overview";

  const [year, scope] = await Promise.all([getCurrentYear(), getStaffScope()]);
  const waitingLetters = isOffice && session.school.higherEd ? (await getFeeLetters({ limit: 200 })).filter((l) => l.status === "pending").length : 0;
  const tabs = <SegLinks label="Fees sections" items={views.map((v) => ({ href: `${BASE}?view=${v.key}`, label: v.key === "letters" && waitingLetters ? `${v.label} (${waitingLetters})` : v.label, active: v.key === view }))} />;
  const frame = (body: React.ReactNode, actions?: React.ReactNode) => (
    <div>
      <PageHeader title="Fees" description={isOffice ? undefined : "View only. Fee records are kept by the office."} actions={actions} />
      {tabs}
      {body}
    </div>
  );
  if (!year) return frame(<EmptyState title="No academic year is open yet" hint="The office creates each new year and starts it on the Promotion page; a brand-new institution's first year is opened by CampusTwin support. See Who to contact." />);

  if (view === "overview") {
    const canDecide = session.staffRole === "principal" || session.staffRole === "management" || session.accessTypes.includes("finance_head");
    const [data, approvals, controls] = await Promise.all([
      getFeeOverview(year.id, scope.sections), isOffice || canDecide ? getFeeApprovals() : Promise.resolve([]),
      canDecide ? getFeeControls(year.id) : Promise.resolve(null),
    ]);
    return frame(
      <div className="space-y-5">
        <FeeApprovals items={approvals} myUid={session.userId} canDecide={canDecide} />
        {controls && <FeeControlsCard controls={controls} higherEd={session.school.higherEd} />}
        <OverviewView data={data} yearName={year.name} edition={session.school.edition} />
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
      <div className="space-y-5">
        <InstalmentRaise instalments={instalments} classes={scope.classes} sections={sections} enrolled={enrolled ?? 0} />
        <RaiseFeesForm classes={scope.classes} classTotals={classTotals} sections={sections} />
        <HostelRentCard controls={controls} />
      </div>,
    );
  }

  if (view === "collect") {
    const q = (strParam(sp.q) ?? "").slice(0, 60);
    const studentId = numParam(sp.student);
    const [matches, asked] = await Promise.all([
      q && !studentId ? searchStudents(q, year.id) : Promise.resolve([]),
      studentId ? getStudentBrief(studentId, year.id) : Promise.resolve(null),
    ]);
    // one match: open that student straight away instead of a one-line list to tap
    const student = asked ?? (matches.length === 1 ? await getStudentBrief(matches[0].id, year.id) : null);
    const [ledger, granted, types, credit, shares] = student
      ? await Promise.all([getStudentLedger(student, { includeCancelled: true }), getStudentConcessions(student.id, year.id), getConcessionTypes(), getStudentCredit(student.id), getSponsorShares(student.id)])
      : [null, [], [], 0, []];
    const due = ledger ? ledger.invoices.reduce((n, i) => n + i.balance, 0) : 0;
    return frame(
      <div className="space-y-5">
        <Card>
          <CardBody>
            <form method="get" action={BASE} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="view" value="collect" />
              <div className="min-w-0 flex-1 sm:max-w-md">
                <Field label="Find a student" htmlFor="fee-q">
                  <Input id="fee-q" name="q" type="search" defaultValue={student ? "" : q} maxLength={60} placeholder="Name or admission number" autoFocus={!student} />
                </Field>
              </div>
              <Button type="submit">Search</Button>
            </form>
            {q && !student && (
              matches.length === 0 ? (
                <p className="mt-3 text-[13px] text-ink-500">No student matches that. Type at least two letters of the name, or the admission number.</p>
              ) : (
                <ul className="mt-3">
                  {matches.map((m) => (
                    <li key={m.id} className="border-t border-hair">
                      <Link prefetch={false} href={`${BASE}?view=collect&student=${m.id}`} className="flex flex-wrap items-baseline justify-between gap-2 py-2 hover:bg-[#F5F9FE]">
                        <span className="font-medium text-[#0F6CBD]">{m.name}</span>
                        <span className="text-[13px] tabular text-ink-500">{[m.classLabel, m.admissionNo].filter(Boolean).join(" · ")}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )
            )}
            {studentId && !student && <p className="mt-3 text-[13px] text-ink-500">That student could not be found.</p>}
          </CardBody>
        </Card>
        {student && ledger && (
          <>
            <Card>
              <CardHeader eyebrow={student.name} title={[student.classLabel, student.admissionNo].filter(Boolean).join(" · ")}
                action={<span className="flex flex-wrap items-center gap-3"><PayBills invoices={ledger.invoices} student={student} loans={session.school.higherEd} /><TuitionCertificateButton studentId={student.id} /><span className="text-[13px] text-ink-700">Total due <span className="font-semibold tabular text-ink-900">{fmtMoney(due)}</span></span></span>} />
              <CardBody className="space-y-3">
                <StudentCredit studentId={student.id} credit={credit} hasOpen={due > 0} />
                <InvoiceTable invoices={ledger.invoices} action={(inv) => <InvoiceActions key={inv.id} invoice={inv} loans={session.school.higherEd} student={student} />} />
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="Payment history" />
              <CardBody><PaymentTable payments={ledger.payments} manage empty="No payments have been recorded for this student." /></CardBody>
            </Card>
            <StudentConcessions studentId={student.id} granted={granted} types={types} />
            <SponsorShares shares={shares} invoices={ledger.invoices} />
            <JoinerBilling studentId={student.id} />
            {session.school.higherEd && <RefundQuoteCard studentId={student.id} />}
          </>
        )}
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
    return frame(
      <div className="space-y-5">
        <form method="get" action={BASE} className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="view" value="dues" />
          <SubmitOnChange />
          <div className="w-44">
            <Field label="Class" htmlFor="fee-class">
              <Select id="fee-class" name="class" defaultValue={classId ?? ""}>
                <option value="">All classes</option>
                {scope.classes.map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
              </Select>
            </Field>
          </div>
          <div className="w-44">
            <Field label="Section" htmlFor="fee-section">
              <Select id="fee-section" name="section" defaultValue={sectionId ?? ""}>
                <option value="">All sections</option>
                {scope.sections.map((s) => (<option key={s.id} value={s.id}>{s.class_name}-{s.name}</option>))}
              </Select>
            </Field>
          </div>
          <div className="w-48">
            <Field label="Overdue" htmlFor="fee-over">
              <Select id="fee-over" name="over" defaultValue={overBy || ""}>
                <option value="">Everyone with dues</option>
                <option value="30">More than 30 days</option>
                <option value="60">More than 60 days</option>
                <option value="90">More than 90 days</option>
              </Select>
            </Field>
          </div>
          <Button type="submit" variant="subtle">Show</Button>
        </form>
        <Card>
          <CardHeader eyebrow="Dues" title={`${label}, ${rows.length} ${rows.length === 1 ? "student" : "students"}, ${fmtMoney(total)} pending`}
            action={<span className="flex flex-wrap gap-2"><CopyNumbersButton rows={rows} /><DemandNoticesButton rows={rows} label={`${label} ${year.name}`} /><DuesExcelButton rows={rows} label={`${label} ${year.name}`} /></span>} />
          <CardBody>
            {rows.length === 0 ? (
              <p className="text-[13px] text-ink-500">No one has fees pending here.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-[14px]">
                  <thead><tr>
                    <th className={TH}>Student</th><th className={TH}>Admission no.</th><th className={TH}>Class</th>
                    <th className={TH_R}>Open invoices</th><th className={TH_R}>Pending</th><th className={`${TH} pl-4`}>Oldest due date</th>
                    {phones && <th className={`${TH} pl-4`}>Parent phone</th>}
                  </tr></thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.studentId} className="border-t border-hair">
                        <td className={TD}>
                          {isOffice
                            ? <Link prefetch={false} href={`${BASE}?view=collect&student=${r.studentId}`} className="font-medium text-[#0F6CBD] hover:underline">{r.name}</Link>
                            : <span className="font-medium text-ink-900">{r.name}</span>}
                        </td>
                        <td className={`${TD} tabular`}>{r.admissionNo}</td>
                        <td className={`${TD} tabular`}>{r.classLabel}</td>
                        <td className={TD_R}>{r.invoices}</td>
                        <td className={`${TD_R} font-semibold`}>{fmtMoney(r.pending)}</td>
                        <td className={`${TD} pl-4 whitespace-nowrap tabular`}>
                          {fmtDay(r.oldestDue)}{r.overdue && <span className="ml-2 text-[12px] font-semibold text-down">{r.daysOverdue} {r.daysOverdue === 1 ? "day" : "days"} overdue</span>}
                        </td>
                        {phones && (
                          <td className={`${TD} pl-4 whitespace-nowrap tabular`}>
                            {r.parentPhone ? <a href={`tel:${r.parentPhone.replace(/[^\d+]/g, "")}`} className="text-[#0F6CBD] hover:underline">{r.parentPhone}</a> : <span className="text-ink-500">—</span>}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardBody>
        </Card>
      </div>,
    );
  }

  if (view === "letters") return frame(<OfficeFeeLetters letters={await getFeeLetters({ limit: 200 })} />);

  // Day-end: what the counter took today, by mode, to tally the cash box before closing
  if (view === "dayend") {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(strParam(sp.day) ?? "") ? strParam(sp.day)! : schoolTodayISO();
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
    return frame(
      <div className="space-y-4">
        <Card>
          <CardHeader eyebrow="Day-end summary" title={fmtDay(day)} action={
            <form className="flex items-center gap-2 text-[13px]"><input type="hidden" name="view" value="dayend" />
              <label htmlFor="dayend-day" className="text-ink-500">Another day</label>
              <input id="dayend-day" type="date" name="day" defaultValue={day} className="h-8 rounded-sm border border-hair px-2" />
              <button className="h-8 rounded-sm border border-hair px-3 hover:bg-panel">Show</button></form>} />
          <CardBody>
            {rows.length === 0 ? <p className="text-[13px] text-ink-500">No fees were collected on this day.</p> : (
              <div className="overflow-x-auto"><table className="w-full text-[13px]">
                <thead><tr><th className={TH}>Mode</th><th className={TH_R}>Receipts</th><th className={TH_R}>Received</th><th className={TH_R}>Refunded</th><th className={TH_R}>Net</th></tr></thead>
                <tbody>
                  {[...by.entries()].map(([mode, m]) => (
                    <tr key={mode}><td className={TD}>{MODE_LABEL[mode as keyof typeof MODE_LABEL] ?? mode}</td><td className={TD_R}>{m.n}</td><td className={TD_R}>{fmtMoney(m.inAmt)}</td><td className={TD_R}>{m.outAmt ? fmtMoney(m.outAmt) : "—"}</td><td className={TD_R}>{fmtMoney(m.inAmt - m.outAmt)}</td></tr>
                  ))}
                  <tr className="font-semibold"><td className={TD}>Total</td><td className={TD_R}>{rows.length}</td><td className={TD_R}>{fmtMoney(totalIn)}</td><td className={TD_R}>{totalOut ? fmtMoney(totalOut) : "—"}</td><td className={TD_R}>{fmtMoney(totalIn - totalOut)}</td></tr>
                </tbody>
              </table></div>
            )}
            {rows.length > 0 && <p className="mt-2 text-[12px] text-ink-500">Match the Cash line with the cash box before closing the counter.</p>}
          </CardBody>
        </Card>
        <DayCloseCard mine={mine} closes={closes} canReopen={canReopen} />
        {rows.length > 0 && (
          <Card><CardHeader eyebrow="Receipts" title="This day's receipts" />
            <CardBody><PaymentTable payments={rows} showStudent empty="" studentHref={(id) => `${BASE}?view=collect&student=${id}`} /></CardBody></Card>
        )}
      </div>,
    );
  }

  // Receipts
  const payments = await getRecentPayments(200);
  return frame(
    <Card>
      <CardHeader eyebrow="Receipts" title="Latest 200 payments and refunds" />
      <CardBody>
        <PaymentTable payments={payments} showStudent empty="No payments have been recorded yet."
          studentHref={isOffice ? (id) => `${BASE}?view=collect&student=${id}` : undefined} />
      </CardBody>
    </Card>,
  );
}

// the office opening the fee ledger is recorded in the access log (0250)
function withBeacon(screen: React.ReactNode) {
  return <><AccessBeacon entity="Fee ledger" />{screen}</>;
}
