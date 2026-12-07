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
import { getFamilyLedger, getFamilyLetters } from "@/lib/data/fees-family";
import {
  FeesNotReady, getConcessionTypes, getDues, getFeeLetters, getFeeHeads, getFeeOverview, getFeeStructure, getInstalments, getRecentPayments, getPaymentsOn,
  getStudentBrief, getStudentConcessions, getStudentLedger, searchStudents, getFeeApprovals, getStudentCredit,
  getSponsorShares, getMyDay, getDayCloses, getFeeControls,
} from "@/lib/data/fees";
import { DayCloseCard, FeeControlsCard, HostelRentCard, JoinerBilling, RefundQuoteCard, SponsorShares } from "@/components/fees/fees-more";
import { InstalmentRaise, StudentConcessions } from "@/components/fees/fees-plan";
import { createClient } from "@/lib/supabase/server";
import { sendTo } from "@/lib/product-redirect";
import { CollectCard, FeeApprovals, InvoiceActions, RaiseFeesForm, StudentCredit } from "@/components/fees/fees-office";
import { FamilyFeeLetters, OfficeFeeLetters } from "@/components/fees/fees-letters";
import { CopyNumbersButton, DemandNoticesButton, DuesExcelButton, TuitionCertificateButton } from "@/components/fees/fees-downloads";
import { FEE_HUE, InvoiceTable, ModeDonut, OverviewView, PaymentTable, ReceiptRows, shortMoney } from "@/components/fees/fees-views";
import { PayOnline } from "@/components/fees/pay-online";
import { Btn, Card, Chip, Choice, Clear, Empty, Filter, FilterBar, Metric, PageHead, PixelBars, RowBlock, Tabs, Track, Kv } from "@/ui/parts";
import { createClient as createSupabase } from "@/lib/supabase/server";
import { fmtDay, fmtMoney, MODE_LABEL } from "@/components/fees/shared";
import { schoolTodayISO } from "@/lib/data/homework";
import type { Session } from "@/lib/session";
import type { InvoiceView, PaymentView } from "@/components/fees/shared";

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

function Plain({ title, next }: { title: string; next?: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-[1240px]">
      <PageHead title="Fees" />
      <Card><Empty icon="fees" title={title} line={next} className="py-14" /></Card>
    </div>
  );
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

// Today at the counter: the receipts as rows and the money by mode, side by side.
function TodayCards({ rows }: { rows: PaymentView[] }) {
  const modes = [...byMode(rows)].map(([mode, m]) => ({ mode, amount: m.inAmt - m.outAmt }));
  const net = modes.reduce((n, m) => n + m.amount, 0);
  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="flex lg:col-span-8">
        <Card title="Today's receipts" href={`${BASE}?view=dayend`} className="w-full">
          <ReceiptRows payments={rows} studentHref={(id) => `${BASE}?view=collect&student=${id}`} />
        </Card>
      </div>
      <div className="flex lg:col-span-4">
        <Card title="Today by mode" className="w-full">
          <ModeDonut label="Taken today by mode" modes={modes} size={120} center={net > 0 ? { value: shortMoney(net), label: "today" } : undefined} />
        </Card>
      </div>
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

  // the family functions (0865) read CampusTwin's own fees, or Finance once the school is cut over
  const [ledger, letters] = await Promise.all([
    getFamilyLedger(student),
    session.school.higherEd ? getFamilyLetters(student) : Promise.resolve([]),
  ]);
  const invoices = ledger.invoices.filter((i) => i.status !== "cancelled");
  const payments = ledger.payments;
  const totalDue = invoices.reduce((n, i) => n + i.balance, 0);
  const overdue = invoices.filter((i) => i.overdue);
  const overdueAmt = overdue.reduce((n, i) => n + i.balance, 0);
  const sb = await createSupabase();
  const [{ data: gw }, frozenRes] = await Promise.all([
    sb.rpc("online_payment_available" as never),
    // the cut-over morning (fee freeze, deploy/eternity-db/once/fee-cutover): a short notice; absent before that file is applied
    Promise.resolve(sb.rpc("fees_frozen" as never)).then((r) => r, () => ({ data: null })),
  ]);
  const frozen = (frozenRes as { data: unknown }).data === true;
  const online = frozen ? null : ((gw ?? []) as unknown as { provider: string; mode: string }[])[0] ?? null;
  const nextDue = invoices.filter((i) => i.balance > 0).map((i) => i.dueDate).sort()[0];
  const totalPaid = invoices.reduce((n, i) => n + i.paid, 0);
  const billed = invoices.reduce((n, i) => n + i.amount, 0);

  return (
    <div className="mx-auto flex max-w-[1240px] flex-col gap-4">
      <PageHead title="Fees" sub={[student.name, student.classLabel].filter(Boolean).join(" ")} />
      {frozen && <Card><p className="text-[14px]">Fees are moving to a new system this morning. Payments open again in a few hours.</p></Card>}
      {session.role === "guardian" && children.length > 1 && (
        <Choice label="Choose a child" items={children.map((c) => ({ href: `${BASE}?child=${c.id}`, label: c.full_name, active: c.id === student.id }))} />
      )}
      <Card flush>
        <div className="flex flex-col divide-y divide-[var(--ct-line)] md:flex-row md:divide-x md:divide-y-0">
          <div className="min-w-0 flex-[1.3] p-5">
            {totalDue > 0 ? (
              <Metric label="Due now" value={fmtMoney(totalDue)} kind={overdueAmt > 0 ? "bad" : "due"} size={32}
                note={overdueAmt > 0 ? <Chip tone="bad">{fmtMoney(overdueAmt)} late</Chip> : nextDue ? `by ${fmtDay(nextDue)}` : undefined} />
            ) : <Clear title="Nothing due" />}
            {totalDue > 0 && <div className="ct-meta mt-3">{online ? `Pay online below${online.mode === "test" ? " (test mode, no real money)" : ""}, or at the office` : "Pay at the office or by bank transfer"}</div>}
          </div>
          <div className="min-w-0 flex-1 p-5">
            <Metric label="Paid this year" value={fmtMoney(totalPaid)} zero={!totalPaid} kind="in" note={billed > 0 ? `of ${fmtMoney(billed)}` : undefined} />
            <Track done={totalPaid} total={billed} className="mt-3" />
          </div>
          <div className="flex min-w-0 flex-col justify-center gap-2 p-5">
            <span className="ct-meta">Fee certificate (tax)</span>
            <TuitionCertificateButton studentId={student.id} />
          </div>
        </div>
      </Card>
      <Card title="Bills">
        <InvoiceTable invoices={invoices} empty={<Empty icon="fees" title="No bills yet" line="Bills appear once the office raises them." />}
          action={online ? (inv) => (inv.balance > 0 ? <PayOnline invoiceId={inv.id} label={`Pay ${fmtMoney(inv.balance)}`} /> : null) : undefined} />
      </Card>
      <Card title="Payments">
        <PaymentTable payments={payments} empty="No payments yet" />
      </Card>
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
    <div className="mx-auto max-w-[1240px]">
      <PageHead title="Fees" sub={[year?.name, isOffice ? null : "View only"].filter(Boolean).join(" ") || undefined}>
        {action ?? (isOffice && view !== "collect" ? <Btn kind="primary" href={`${BASE}?view=collect`}>Collect fee</Btn> : undefined)}
      </PageHead>
      <Tabs label="Fees sections" items={views.map((v) => ({ href: `${BASE}?view=${v.key}`, label: v.label, active: v.key === view, needs: v.key === "letters" ? waitingLetters : 0 }))} />
      {body}
    </div>
  );
  if (!year) return frame(
    <Card><Empty icon="fees" title="No year open yet" action={<Btn href="/dashboard/promotion">Start the new year</Btn>} className="py-14" /></Card>,
  );

  if (view === "overview") {
    const canDecide = session.staffRole === "principal" || session.staffRole === "management" || session.accessTypes.includes("finance_head");
    const [data, approvals, controls, days] = await Promise.all([
      getFeeOverview(year.id, scope.sections), isOffice || canDecide ? getFeeApprovals() : Promise.resolve([]),
      canDecide ? getFeeControls(year.id) : Promise.resolve(null), lastThirtyDays(),
    ]);
    return frame(
      <div className="flex flex-col gap-4">
        <FeeApprovals items={approvals} myUid={session.userId} canDecide={canDecide} />
        <OverviewView data={data} yearName={year.name} edition={session.school.edition} days={days} />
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

    // one big field: name or admission number, Enter to find
    const search = (
      <form method="get" action={BASE} className="flex gap-2" role="search">
        <input type="hidden" name="view" value="collect" />
        <label htmlFor="fee-q" className="sr-only">Student name or admission number</label>
        <span className="ct-bigsearch flex-1">
          <Icon name="search" size={20} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[var(--ct-muted)]" />
          <input id="fee-q" name="q" type="search" defaultValue={student ? "" : q} maxLength={60} placeholder="Find a student by name or admission number"
            autoFocus={!student} autoComplete="off" />
        </span>
        <button type="submit" className="ct-btn h-12! px-5!">Find</button>
      </form>
    );

    if (!student || !ledger) {
      return frame(
        <div className="flex flex-col gap-4">
          {search}
          {q ? (
            matches.length === 0 ? (
              <Card><Empty icon="students" title="No student found" line="Try two letters of the name, or the admission number." /></Card>
            ) : (
              <Card title="Students found">
                {matches.map((m) => (
                  <RowBlock key={m.id} name={m.name} href={`${BASE}?view=collect&student=${m.id}`}
                    code={<><Kv k="Class" v={m.classLabel} /><Kv k="Adm no" v={m.admissionNo} /></>}
                    actions={<Btn size={28} href={`${BASE}?view=collect&student=${m.id}`}>Open</Btn>} />
                ))}
              </Card>
            )
          ) : studentId ? (
            <Card><Empty icon="students" title="Student not found" line="Search again by name or admission number." /></Card>
          ) : null}
          <TodayCards rows={today} />
        </div>,
      );
    }

    const live = ledger.invoices.filter((i) => i.status !== "cancelled");
    const billed = live.reduce((n, i) => n + i.amount, 0);
    const paid = live.reduce((n, i) => n + i.paid, 0);
    const late = live.filter((i) => i.overdue && i.balance > 0).reduce((n, i) => n + i.balance, 0);
    return frame(
      <div className="flex flex-col gap-4">
        {search}
        <Card>
          <RowBlock name={student.name} faceSize={48}
            title={<span className="text-[16px] font-semibold">{student.name}</span>}
            code={<><Kv k="Class" v={student.classLabel} /><Kv k="Adm no" v={student.admissionNo} /></>}
            chips={due > 0
              ? <>{late > 0 && <Chip tone="bad">{fmtMoney(late)} late</Chip>}<Chip tone={late > 0 ? "bad" : "neutral"}>{fmtMoney(due)} due</Chip></>
              : <Chip tone="ok">Nothing due</Chip>}
            aside={billed > 0 ? (
              <span className="flex w-[200px] flex-col gap-2">
                <span className="flex items-baseline justify-between gap-2 text-[12px] font-normal text-[var(--ct-muted)]">
                  <span>Paid this year</span><span className="tabular-nums text-[var(--ct-text)]">{fmtMoney(paid)}/{fmtMoney(billed)}</span>
                </span>
                <Track done={paid} total={billed} />
              </span>
            ) : undefined} />
          <StudentCredit studentId={student.id} credit={credit} hasOpen={due > 0} />
        </Card>
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="flex min-w-0 lg:col-span-8">
            <Card title="Dues" className="w-full min-w-0">
              <InvoiceTable invoices={ledger.invoices}
                empty={<Empty icon="fees" title="No bills yet" action={<Btn href={`${BASE}?view=raise`}>Raise fees</Btn>} />}
                action={(inv: InvoiceView) => <InvoiceActions key={inv.id} invoice={inv} loans={session.school.higherEd} student={student} />} />
            </Card>
          </div>
          <div className="flex lg:col-span-4">
            <Card title="Collect" className="w-full">
              <CollectCard invoices={ledger.invoices} student={student} loans={session.school.higherEd} />
            </Card>
          </div>
        </div>
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="flex min-w-0 lg:col-span-8">
            <Card title="Payments" right={<TuitionCertificateButton studentId={student.id} />} className="w-full min-w-0">
              <PaymentTable payments={ledger.payments} manage empty="No payments yet" />
            </Card>
          </div>
          <div className="flex lg:col-span-4">
            <Card title="Today's receipts" href={`${BASE}?view=dayend`} className="w-full">
              <ReceiptRows payments={today} studentHref={(id) => `${BASE}?view=collect&student=${id}`} />
            </Card>
          </div>
        </div>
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
    const age = (lo: number, hi: number) => rows.filter((r) => (lo === 0 ? !r.overdue : r.overdue && r.daysOverdue >= lo && r.daysOverdue <= hi)).reduce((n, r) => n + r.pending, 0);
    const ages = [
      { key: "0", label: "Not late yet", value: age(0, 0) },
      { key: "1", label: "Up to 30 days", value: age(1, 30) },
      { key: "31", label: "31–90 days", value: age(31, 90) },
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
      <div className="flex flex-col gap-4">
        <FilterBar label="Dues filters">
          <Filter label="Class" items={[{ href: href({ over: overBy }), label: "All", active: !classId && !sectionId },
            ...scope.classes.map((c) => ({ href: href({ class: c.id, over: overBy }), label: c.name, active: c.id === classId }))]} />
          <Filter label="Section" items={[{ href: href({ class: classId, over: overBy }), label: "All", active: !sectionId },
            ...scope.sections.map((s) => ({ href: href({ section: s.id, over: overBy }), label: `${s.class_name}-${s.name}`, active: s.id === sectionId }))]} />
          <Filter label="Late by" items={[0, 30, 60, 90].map((d) => ({ href: href({ class: classId, section: sectionId, over: d }), label: d ? `Over ${d} days` : "Any", active: d === overBy }))} />
        </FilterBar>

        <div className="grid gap-4 lg:grid-cols-12">
          <div className="flex lg:col-span-4">
            <Card title="To collect" meta={label} className="w-full">
              <Metric label={`${rows.length} ${rows.length === 1 ? "student" : "students"}`} value={fmtMoney(total)} zero={!total} kind="due" size={32} />
            </Card>
          </div>
          <div className="flex lg:col-span-8">
            <Card title="How late" className="w-full">
              <PixelBars label="Dues by how late" items={ages} color="var(--ct-bad)" format={fmtMoney} empty="No dues" />
            </Card>
          </div>
        </div>

        <Card title="Students with dues" meta={label}
          right={rows.length > 0 && <><CopyNumbersButton rows={rows} /><DemandNoticesButton rows={rows} label={`${label} ${year.name}`} /><DuesExcelButton rows={rows} label={`${label} ${year.name}`} /></>}>
          {rows.length === 0 ? <Clear title="No dues here" line={`Everyone in ${label} has paid.`} /> : (
            <div>
              {rows.map((r) => (
                <RowBlock key={r.studentId} name={r.name} href={isOffice ? `${BASE}?view=collect&student=${r.studentId}` : undefined}
                  code={<><Kv k="Class" v={r.classLabel} /><Kv k="Adm no" v={r.admissionNo} /></>}
                  chips={r.overdue ? <Chip tone="bad">{r.daysOverdue}d late</Chip> : undefined}
                  aside={<>
                    {r.parentPhone && <a href={`tel:${r.parentPhone.replace(/[^\d+]/g, "")}`} className="ct-link relative z-[1] text-[14px] font-normal">{r.parentPhone}</a>}
                    <span className="flex flex-col items-end">
                      <span>{fmtMoney(r.pending)}</span>
                      <span className="ct-meta font-normal">{r.invoices} {r.invoices === 1 ? "bill" : "bills"} from {fmtDay(r.oldestDue)}</span>
                    </span>
                  </>}
                  actions={isOffice ? <Btn size={28} href={`${BASE}?view=collect&student=${r.studentId}`}>Collect</Btn> : undefined} />
              ))}
            </div>
          )}
        </Card>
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
    const by = byMode(rows);
    const totalIn = rows.filter((r) => !r.isRefund).reduce((a, r) => a + r.amount, 0);
    const totalOut = rows.filter((r) => r.isRefund).reduce((a, r) => a + r.amount, 0);
    const modes = [...by.entries()].sort((a, b) => (b[1].inAmt - b[1].outAmt) - (a[1].inAmt - a[1].outAmt));
    const cash = by.get("cash");
    const net = totalIn - totalOut;
    return frame(
      <div className="flex flex-col gap-4">
        <FilterBar label="Day">
          <form className="flex items-center gap-2">
            <input type="hidden" name="view" value="dayend" />
            <span className="ct-filter ct-filter-date">
              <span className="ct-filter-k">Day</span>
              <input type="date" name="day" aria-label="Day" defaultValue={day} max={schoolTodayISO()} />
            </span>
            <Btn type="submit" kind="quiet">Show</Btn>
          </form>
        </FilterBar>
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="flex lg:col-span-4">
            <Card title={isToday ? "Taken today" : `Taken on ${fmtDay(day)}`} className="w-full">
              <div className="ct-metrics mb-5">
                <Metric label={`${rows.length} ${rows.length === 1 ? "receipt" : "receipts"}`} value={fmtMoney(net)} zero={!net} kind="in" size={28}
                  note={totalOut ? `${fmtMoney(totalOut)} refunded` : undefined} />
                {cash && <Metric label="Cash box" info="What the cash box should hold for this day." value={fmtMoney(cash.inAmt - cash.outAmt)} />}
              </div>
              <ModeDonut label="Taken by mode" size={120} modes={modes.map(([mode, m]) => ({ mode, amount: m.inAmt - m.outAmt }))}
                center={net > 0 ? { value: shortMoney(net), label: "net" } : undefined} />
            </Card>
          </div>
          <div className="flex min-w-0 lg:col-span-8">
            <Card title="By mode" className="w-full min-w-0">
              {rows.length === 0 ? <p className="ct-meta py-6 text-center">No fees yet</p> : (
                <div className="overflow-x-auto">
                  <table className="ct-table">
                    <thead><tr><th>Mode</th><th className="text-right">Receipts</th><th className="text-right">Received</th><th className="text-right">Refunded</th><th className="text-right pr-0!">Net</th></tr></thead>
                    <tbody>
                      {modes.map(([mode, m]) => (
                        <tr key={mode}>
                          <td>{MODE_LABEL[mode as keyof typeof MODE_LABEL] ?? mode}</td>
                          <td className="text-right tabular-nums text-[var(--ct-text-2)]">{m.n}</td>
                          <td className="text-right font-semibold tabular-nums" style={{ color: FEE_HUE }}>{fmtMoney(m.inAmt)}</td>
                          <td className={`text-right tabular-nums ${m.outAmt ? "font-semibold text-[var(--ct-bad)]" : "text-[var(--ct-muted)]"}`}>{m.outAmt ? fmtMoney(m.outAmt) : "—"}</td>
                          <td className="pr-0! text-right font-semibold tabular-nums">{fmtMoney(m.inAmt - m.outAmt)}</td>
                        </tr>
                      ))}
                      <tr className="font-semibold">
                        <td>Total</td><td className="text-right tabular-nums">{rows.length}</td><td className="text-right tabular-nums">{fmtMoney(totalIn)}</td>
                        <td className="text-right tabular-nums">{totalOut ? fmtMoney(totalOut) : "—"}</td><td className="pr-0! text-right tabular-nums">{fmtMoney(net)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        </div>
        <DayCloseCard mine={mine} closes={closes} canReopen={canReopen} />
        {rows.length > 0 && (
          <Card title="Receipts" meta={fmtDay(day)}>
            <PaymentTable payments={rows} showStudent empty="" studentHref={(id) => `${BASE}?view=collect&student=${id}`} />
          </Card>
        )}
      </div>,
    );
  }

  // Receipts
  const payments = await getRecentPayments(200);
  return frame(
    <Card title="Receipts" meta="Latest 200">
      <PaymentTable payments={payments} showStudent
        empty={<Empty icon="fees" title="No receipts yet" action={isOffice ? <Btn href={`${BASE}?view=collect`}>Collect a fee</Btn> : undefined} />}
        studentHref={isOffice ? (id) => `${BASE}?view=collect&student=${id}` : undefined} />
    </Card>,
  );
}

// the office opening the fee ledger is recorded in the access log (0250)
function withBeacon(screen: React.ReactNode) {
  return <><AccessBeacon entity="Fee ledger" />{screen}</>;
}
