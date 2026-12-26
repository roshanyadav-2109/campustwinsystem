// Fees. The office lands on the counter: find the student, collect in the side panel, print the receipt there.
import { AccessBeacon } from "@/components/access-beacon";
import { isFinance } from "@/lib/roles";
import Link from "@/components/ui/hover-link";
import { seesMoney } from "@/lib/money";
import { getSession, getCurrentYear } from "@/lib/session";
import { higherWords } from "@/i18n/translate";
import { guardTab } from "@/lib/access";
import { numParam, strParam } from "@/lib/utils";
import { getStaffScope } from "@/lib/data/scope";
import { getMyChildren } from "@/lib/data/analytics";
import { chosenChildCookie } from "@/lib/chosen-child-server";
import { getFamilyLedger, getFamilyLetters } from "@/lib/data/fees-family";
import {
  FeesNotReady, getConcessionTypes, getDues, getFeeLetters, getFeeHeads, getFeeOverview, getFeeStructure, getInstalments, getRecentPayments, getPaymentsOn,
  getStudentBrief, getStudentConcessions, getStudentLedger, searchStudents, getFeeApprovals, getStudentCredit,
  getSponsorShares, getMyDay, getDayCloses, getFeeControls,
} from "@/lib/data/fees";
import { CloseMyDay, DayCloses, FeeControlsCard, HostelRentCard, JoinerBilling, RefundQuoteCard, SponsorShares } from "@/components/fees/fees-more";
import { InstalmentRaise, StudentConcessions } from "@/components/fees/fees-plan";
import { createClient } from "@/lib/supabase/server";
import { sendTo } from "@/lib/product-redirect";
import { CollectCard, FeeApprovals, RaiseFeesForm, StudentCredit } from "@/components/fees/fees-office";
import { OfficeFeeLetters } from "@/components/fees/fees-letters";
import { CopyNumbersButton, DemandNoticesButton, DuesExcelButton, TuitionCertificateForm } from "@/components/fees/fees-downloads";
import { ModeDonut, ModeTable, OverviewView, shortMoney, toReceipt } from "@/components/fees/fees-views";
import { BillsList, DayFilter, DuesList, ReceiptsList } from "@/components/fees/fees-lists";
import { StudentFees } from "@/components/student/fees";
import { Face, BarList, Btn, Filter, FilterBar, Input, PageHead, Tabs } from "@/ui/parts";
import { Bar, Insight, InsightRow } from "@/ui/kit";
import { FactBlocks, None, PanelButton, Records } from "@/components/student/record-list";
import { createClient as createSupabase } from "@/lib/supabase/server";
import { fmtDay, fmtMoney } from "@/components/fees/shared";
import { schoolTodayISO } from "@/lib/data/homework";
import type { Session } from "@/lib/session";
import type { PaymentView } from "@/components/fees/shared";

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

function Plain({ title, next }: { title: string; next?: string }) {
  return <div><PageHead title="Fees" /><None art={next ? "not-set-up" : "no-access"} title={title}>{next ?? "Contact the office about fees."}</None></div>;
}

// Fees taken each day over the last 30 days, net of refunds (the same read as Home's fee chart).
async function lastThirtyDays(): Promise<{ day: string; amount: number }[]> {
  const today = schoolTodayISO();
  const addDays = (iso: string, d: number) => { const x = new Date(`${iso}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); };
  const from = addDays(today, -29);
  const supabase = await createClient();
  const { data } = await supabase.schema("fees" as never).from("fee_payment" as never)
    .select("amount, is_refund, paid_on").gte("paid_on", from).lte("paid_on", today).eq("is_test", false).limit(5000);
  const byDay = new Map<string, number>();
  for (const r of (data ?? []) as { amount: number; is_refund: boolean | null; paid_on: string }[]) {
    byDay.set(r.paid_on, (byDay.get(r.paid_on) ?? 0) + (r.is_refund ? -1 : 1) * Number(r.amount));
  }
  return Array.from({ length: 30 }, (_, i) => { const day = addDays(from, i); return { day, amount: byDay.get(day) ?? 0 }; });
}

// Net money by mode for a list of receipts (refunds come off the mode they went back by).
function byMode(rows: PaymentView[]) {
  const by = new Map<string, { n: number; inAmt: number; outAmt: number }>();
  for (const r of rows) {
    const m = by.get(r.mode) ?? { n: 0, inAmt: 0, outAmt: 0 };
    m.n += 1; if (r.isRefund) m.outAmt += r.amount; else m.inAmt += r.amount;
    by.set(r.mode, m);
  }
  return by;
}

export default async function FeesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const denied = await guardTab(BASE);
  if (denied) return denied;
  const sp = await searchParams;
  const session = (await getSession())!;

  try {
    if (session.role === "student" || session.role === "guardian") return await ownerScreen(session, sp);
    // a principal sees no money here (src/lib/money.ts)
    if ((session.seesAll || isFinance(session)) && seesMoney(session)) return withBeacon(await adminScreen(session, sp));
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
  if (!student) return <div><PageHead title="Fees" /><p>No bills yet. They come here when the office raises them.</p></div>;

  // the family functions (0865) read CampusTwin's own fees, or Finance once the school is cut over
  const [ledger, letters] = await Promise.all([
    getFamilyLedger(student),
    session.school.higherEd ? getFamilyLetters(student) : Promise.resolve([]),
  ]);
  const invoices = ledger.invoices.filter((i) => i.status !== "cancelled");
  const payments = ledger.payments;
  const sb = await createSupabase();
  const [{ data: gw }, frozenRes] = await Promise.all([
    sb.rpc("online_payment_available" as never),
    // the cut-over morning (fee freeze, deploy/eternity-db/once/fee-cutover): a short notice; absent before that file is applied
    Promise.resolve(sb.rpc("fees_frozen" as never)).then((r) => r, () => ({ data: null })),
  ]);
  const frozen = (frozenRes as { data: unknown }).data === true;
  const online = frozen ? null : ((gw ?? []) as unknown as { provider: string; mode: string }[])[0] ?? null;
  const groups = new Map<number, PaymentView[]>(); // lines of one combined receipt (0801), so its download prints the whole payment
  for (const p of payments) if (p.groupId && p.kind === "payment") groups.set(p.groupId, [...(groups.get(p.groupId) ?? []), p]);

  return <StudentFees key={student.id} parent={session.role === "guardian"} student={{ id: student.id, name: student.name }} family={children.map((c) => ({ id: c.id, name: c.full_name }))} bills={invoices} frozen={frozen}
    payments={payments.map((p) => ({ id: p.id, invoiceId: p.invoiceId, invoiceTitle: p.invoiceTitle, receiptNo: p.receiptNo, groupNo: p.groupNo, paidOn: p.paidOn, amount: p.amount, mode: p.mode, reference: p.reference, note: p.note, isRefund: p.isRefund, kind: p.kind, status: p.status, chequeStatus: p.chequeStatus,
      receipt: toReceipt(p, p.groupId ? groups.get(p.groupId) : undefined) }))}
    letters={session.school.higherEd ? letters : null} online={online && { test: online.mode === "test" }} />;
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
  // Once this school's fees are kept in Eternity Finance (0867 cut-over), the office works there with the same login, on the same student;
  // the principal and management keep the read-only overview here (owner decision D6). Nothing changes for a school still on CampusTwin.
  if (isOffice) {
    const student = numParam(sp.student);
    const to: Record<ViewKey, string> = {
      collect: student ? `/fees/collect?student=${student}` : "/fees/collect", dues: "/fees/defaulters", receipts: "/fees/receipts",
      dayend: "/fees/day-close", overview: "/fees", raise: "/fees/demands", letters: "/fees/letters",
    };
    sendTo("finance", session, "fees", to[view]);
  }

  const [year, scope] = await Promise.all([getCurrentYear(), getStaffScope()]);
  const waitingLetters = isOffice && session.school.higherEd ? (await getFeeLetters({ limit: 200 })).filter((l) => l.status === "pending").length : 0;
  const frame = (body: React.ReactNode, action?: React.ReactNode) => (
    <div>
      <PageHead title="Fees" sub={isOffice ? undefined : <span>View only</span>}>
        {action ?? (isOffice && view !== "collect" ? <Btn kind="primary" href={`${BASE}?view=collect`}>Collect fee</Btn> : undefined)}
      </PageHead>
      <Tabs label="Fees sections" items={views.map((v) => ({ href: `${BASE}?view=${v.key}`, label: v.label, active: v.key === view, needs: v.key === "letters" ? waitingLetters : 0 }))} />
      {body}
    </div>
  );
  if (!year) return frame(
    <None art="no-school-year">No year open yet. <Link href="/dashboard/promotion" className="underline underline-offset-[3px]">Start the new year</Link></None>,
  );

  if (view === "overview") {
    const canDecide = session.staffRole === "principal" || session.staffRole === "management" || session.accessTypes.includes("finance_head");
    const [data, approvals, controls, days] = await Promise.all([
      getFeeOverview(year.id, scope.sections), isOffice || canDecide ? getFeeApprovals() : Promise.resolve([]),
      canDecide ? getFeeControls(year.id) : Promise.resolve(null), lastThirtyDays(),
    ]);
    return frame(
      <>
        <FeeApprovals items={approvals} myUid={session.userId} canDecide={canDecide} />
        <OverviewView data={data} yearName={year.name} edition={session.school.edition} days={days} office={isOffice} />
        {controls && <FeeControlsCard controls={controls} higherEd={session.school.higherEd} />}
      </>,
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
      <InstalmentRaise instalments={instalments} classes={scope.classes} sections={sections} enrolled={enrolled ?? 0}
        right={<>
          {controls.hostels.length > 0 && <PanelButton label="Hostel rent" kind="secondary"><HostelRentCard controls={controls} /></PanelButton>}
          <Btn href="/dashboard/settings/fees">Fee heads and amounts</Btn>
        </>} />,
      <PanelButton label="Raise one bill" title="One bill for the year" icon="plus"><RaiseFeesForm classes={scope.classes} classTotals={classTotals} sections={sections} /></PanelButton>,
    );
  }

  if (view === "collect") {
    const q = (strParam(sp.q) ?? "").slice(0, 60);
    const studentId = numParam(sp.student);
    const [matches, askedStudent, today] = await Promise.all([
      q && !studentId ? searchStudents(q, year.id) : Promise.resolve([]),
      studentId ? getStudentBrief(studentId, year.id) : Promise.resolve(null),
      getPaymentsOn(schoolTodayISO()),
    ]);
    // one match: open that student straight away instead of a one-line list to tap
    const student = askedStudent ?? (matches.length === 1 ? await getStudentBrief(matches[0].id, year.id) : null);
    const [ledger, granted, types, credit, shares] = student
      ? await Promise.all([getStudentLedger(student, { includeCancelled: true }), getStudentConcessions(student.id, year.id), getConcessionTypes(), getStudentCredit(student.id), getSponsorShares(student.id)])
      : [null, [], [], 0, []];
    const due = ledger ? ledger.invoices.reduce((n, i) => n + i.balance, 0) : 0;

    // name or admission number, Enter to find
    const search = (
      <form method="get" action={BASE} className="mb-6 flex w-full max-w-[560px] gap-2" role="search">
        <input type="hidden" name="view" value="collect" />
        <label htmlFor="fee-q" className="sr-only">Student name or admission number</label>
        <Input id="fee-q" name="q" type="search" defaultValue={student ? "" : q} maxLength={60} placeholder="Student name or admission number" autoFocus={!student} autoComplete="off" />
        <Btn type="submit" kind={student ? "secondary" : "primary"}>Find</Btn>
      </form>
    );

    if (!student || !ledger) {
      const modes = [...byMode(today)].map(([mode, m]) => ({ mode, amount: m.inAmt - m.outAmt }));
      const net = modes.reduce((n, m) => n + m.amount, 0);
      return frame(
        <>
          {search}
          {(q || studentId) && (
            <div className="mb-9">
              {q && matches.length > 0
                ? <Records label="Students found" title="Students found" columns={[{ label: "Student", width: "40%" }, { label: "Class" }, { label: "Admission number" }]}
                    rows={matches.map((m) => ({ id: m.id, name: m.name, cells: [<span key="n" className="flex items-center gap-3"><Face name={m.name} photo={m.photo} gender={m.gender} size={28} />{m.name}</span>, m.classLabel, m.admissionNo], href: `${BASE}?view=collect&student=${m.id}` }))} />
                : <None art="no-results">No student found. Try two letters of the name, or the admission number.</None>}
            </div>
          )}
          {today.length > 0 && (
            <InsightRow>
              <Insight title="Taken today" href={`${BASE}?view=dayend`} figure={fmtMoney(net)} word={`${today.length} ${today.length === 1 ? "receipt" : "receipts"}`} />
              <Insight title="How it was paid"><ModeDonut label="Taken today by mode" modes={modes} center={net > 0 ? { value: shortMoney(net), label: "today" } : undefined} /></Insight>
            </InsightRow>
          )}
          <ReceiptsList title="Today's receipts" payments={today} showStudent openStudent newestLast none="No fees taken today yet" />
        </>,
      );
    }

    const live = ledger.invoices.filter((i) => i.status !== "cancelled");
    const billed = live.reduce((n, i) => n + i.amount, 0);
    const paid = live.reduce((n, i) => n + i.paid, 0);
    const late = live.filter((i) => i.overdue && i.balance > 0).reduce((n, i) => n + i.balance, 0);
    const paidPct = billed > 0 ? Math.round((paid / billed) * 100) : 0;
    const openBills = ledger.invoices.some((i) => i.balance > 0 && i.status !== "cancelled");
    return frame(
      <div key={student.id}>
        {search}
        <div className="mb-4 flex min-h-9 flex-wrap items-center gap-2">
          <h2 className="t-h2 mr-auto flex items-center gap-3 text-ink-900"><Face name={student.name} photo={student.photo} gender={student.gender} size={28} />{student.name}</h2>
          {(types.length > 0 || granted.length > 0) && <PanelButton label="Concessions" kind="secondary"><StudentConcessions studentId={student.id} granted={granted} types={types} /></PanelButton>}
          {(shares.length > 0 || openBills) && <PanelButton label="Sponsor or scholarship" kind="secondary"><SponsorShares shares={shares} invoices={ledger.invoices} /></PanelButton>}
          {/* the form is open when the student owes something: collecting is what the counter is for */}
          <PanelButton label="Collect" title={`Collect from ${student.name}`} startOpen={due > 0}><CollectCard invoices={ledger.invoices} student={student} loans={session.school.higherEd} /></PanelButton>
        </div>
        <FactBlocks facts={[
          ["Class", student.classLabel], ["Admission number", student.admissionNo],
          ["Due", due > 0 ? <>{fmtMoney(due)}{late > 0 && <span className="text-[var(--k-alert)]">, {late === due ? "all" : fmtMoney(late)} late</span>}</> : "Nothing due"],
          ["Paid this year", billed > 0 && <span key="p" className="block">{fmtMoney(paid)}/{fmtMoney(billed)}<span className="mt-2 block"><Bar pct={paidPct} label={`${paidPct}% paid`} /></span></span>],
          ["Concessions", granted.map((g) => g.name).join(", ")],
        ]} />
        <StudentCredit studentId={student.id} credit={credit} hasOpen={due > 0} />
        <div className="mb-9">
          <BillsList invoices={ledger.invoices} student={student} loans={session.school.higherEd}
            right={<><PanelButton label="Joined mid-year" kind="secondary"><JoinerBilling studentId={student.id} /></PanelButton>{ledger.invoices.length === 0 && <Btn href={`${BASE}?view=raise`}>Raise fees</Btn>}</>} />
        </div>
        <ReceiptsList title="Payments" payments={ledger.payments} manage none="No payments yet"
          right={<>
            {session.school.higherEd && <PanelButton label="Refund on withdrawal" kind="secondary"><RefundQuoteCard studentId={student.id} /></PanelButton>}
            <PanelButton label="Tuition certificate" kind="secondary"><TuitionCertificateForm studentId={student.id} /></PanelButton>
          </>} />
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
    const age = (lo: number, hi: number) => rows.filter((r) => (lo === 0 ? !r.overdue : r.overdue && r.daysOverdue >= lo && r.daysOverdue <= hi)).reduce((n, r) => n + r.pending, 0);
    const ages = [
      { key: "0", label: "Not late yet", value: age(0, 0) },
      { key: "1", label: "Up to 30 days", value: age(1, 30) },
      { key: "31", label: "31 to 90 days", value: age(31, 90) },
      { key: "90", label: "Over 90 days", value: age(91, Infinity) },
    ].map((a) => ({ ...a, text: fmtMoney(a.value) }));
    // filters are links: choosing a class clears the section, so the two never disagree
    const href = (p: { class?: number | null; section?: number | null; over?: number }) => {
      const u = new URLSearchParams({ view: "dues" });
      if (p.class) u.set("class", String(p.class));
      if (p.section) u.set("section", String(p.section));
      if (p.over) u.set("over", String(p.over));
      return `${BASE}?${u}`;
    };
    return frame(
      <>
        {rows.length > 0 && (
          <InsightRow>
            <Insight title="To collect" figure={fmtMoney(total)} word={`${rows.length} ${rows.length === 1 ? "student" : "students"} in ${label}`} />
            <Insight title="How late"><BarList label="Dues by how late" items={ages} color="var(--ct-bad)" format={fmtMoney} empty="No dues" /></Insight>
          </InsightRow>
        )}
        <FilterBar label="Dues filters" clear={classId || sectionId || overBy ? href({}) : null}
          right={rows.length > 0 && <><CopyNumbersButton rows={rows} /><DemandNoticesButton rows={rows} label={`${label} ${year.name}`} /><DuesExcelButton rows={rows} label={`${label} ${year.name}`} /></>}>
          <Filter label="Class" items={[{ href: href({ over: overBy }), label: "All", active: !classId && !sectionId },
            ...scope.classes.map((c) => ({ href: href({ class: c.id, over: overBy }), label: c.name, active: c.id === classId }))]} />
          <Filter label="Section" items={[{ href: href({ class: classId, over: overBy }), label: "All", active: !sectionId },
            ...scope.sections.map((s) => ({ href: href({ section: s.id, over: overBy }), label: `${s.class_name}-${s.name}`, active: s.id === sectionId }))]} />
          <Filter label="Late by" items={[0, 30, 60, 90].map((d) => ({ href: href({ class: classId, section: sectionId, over: d }), label: d ? `Over ${d} days` : "Any", active: d === overBy }))} />
        </FilterBar>
        <DuesList key={`${classId}-${sectionId}-${overBy}`} rows={rows} office={isOffice} none={overBy ? `Nobody in ${label} is over ${overBy} days late.` : `No dues here. Everyone in ${label} has paid.`} />
      </>,
    );
  }

  if (view === "letters") return frame(<OfficeFeeLetters letters={await getFeeLetters({ limit: 200 })} />);

  // Day end: what the counter took on a day, by mode, to tally the cash box before closing
  if (view === "dayend") {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(strParam(sp.day) ?? "") ? strParam(sp.day)! : schoolTodayISO();
    const isToday = day === schoolTodayISO();
    const canReopen = session.staffRole === "principal" || session.staffRole === "management" || session.accessTypes.includes("finance_head");
    const [rows, mine, closes] = await Promise.all([getPaymentsOn(day), getMyDay(day), getDayCloses(day)]);
    const by = byMode(rows);
    const totalIn = rows.filter((r) => !r.isRefund).reduce((a, r) => a + r.amount, 0);
    const totalOut = rows.filter((r) => r.isRefund).reduce((a, r) => a + r.amount, 0);
    const modes = [...by.entries()].sort((a, b) => (b[1].inAmt - b[1].outAmt) - (a[1].inAmt - a[1].outAmt));
    const cash = by.get("cash");
    const net = totalIn - totalOut;
    return frame(
      <>
        <FilterBar label="Day"><DayFilter day={day} today={schoolTodayISO()} /></FilterBar>
        {rows.length === 0 ? <div className="mb-9"><None art="no-payments">{isToday ? "No fees taken today yet" : `No fees taken on ${fmtDay(day)}`}</None></div> : (
          <>
            <InsightRow>
              <Insight title={isToday ? "Taken today" : `Taken on ${fmtDay(day)}`} figure={fmtMoney(net)} word={`${rows.length} ${rows.length === 1 ? "receipt" : "receipts"}${totalOut ? `, ${fmtMoney(totalOut)} refunded` : ""}`} />
              {cash && <Insight title="Cash box" figure={fmtMoney(cash.inAmt - cash.outAmt)} word="should be in the box" />}
              <Insight title="How it was paid"><ModeDonut label="Taken by mode" modes={modes.map(([mode, m]) => ({ mode, amount: m.inAmt - m.outAmt }))} center={net > 0 ? { value: shortMoney(net), label: "net" } : undefined} /></Insight>
            </InsightRow>
            <ModeTable modes={modes.map(([mode, m]) => ({ mode, ...m }))} />
          </>
        )}
        <DayCloses closes={closes} canReopen={canReopen} />
        {rows.length > 0 && <ReceiptsList title="Receipts" payments={rows} showStudent openStudent search none="" />}
      </>,
      mine ? <PanelButton key={day} label={mine.closed ? "My day" : "Close my day"} title={mine.closed ? `My day, ${fmtDay(day)}` : `Close my day, ${fmtDay(day)}`} kind={mine.closed ? "secondary" : "primary"}><CloseMyDay mine={mine} /></PanelButton> : undefined,
    );
  }

  // Receipts: the latest 200
  return frame(<ReceiptsList payments={await getRecentPayments(200)} showStudent openStudent={isOffice} search
    none={<>No receipts yet.{isOffice && <> <Link href={`${BASE}?view=collect`} className="underline underline-offset-[3px]">Collect a fee</Link></>}</>} />);
}

// the office opening the fee ledger is recorded in the access log (0250)
function withBeacon(screen: React.ReactNode) {
  return <><AccessBeacon entity="Fee ledger" />{screen}</>;
}
