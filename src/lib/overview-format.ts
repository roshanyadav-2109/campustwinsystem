// Institution overview (LINK-E, 0600-0601): turns each section's summary (counts and totals only) into figures, shared
// by the CampusTwin screen and the console's account view so both say the same thing in the same words.
export type OverviewSection = "students" | "hr" | "finance" | "ops" | "desk" | "placement" | "alumni" | "links";
export const SECTIONS: OverviewSection[] = ["students", "hr", "finance", "ops", "desk", "placement", "alumni", "links"];

export const SECTION_TITLE: Record<OverviewSection, string> = {
  students: "Students and academics", hr: "Staff", finance: "Money", ops: "Operations", desk: "Requests",
  placement: "Placement", alumni: "Alumni", links: "Link health",
};
export const SECTION_FROM: Record<OverviewSection, string> = {
  students: "CampusTwin", hr: "Eternity HR", finance: "Eternity Finance", ops: "Operations", desk: "Eternity Desk",
  placement: "Eternity Placement", alumni: "Eternity Alumni", links: "Product links",
};
export const PRODUCT_NAME: Record<string, string> = {
  campustwin: "CampusTwin", hr: "HR", finance: "Finance", desk: "Desk", alumni: "Alumni", placement: "Placement", ops: "Operations",
};

/** Figures about the institution's money: left out for a principal (src/lib/money.ts). A graduate's pay is not one of them. */
export const MONEY_FIGURE = /^(Fees|Fee dues|Fee postings|Payroll cost|Statutory dues|Mess bills|Donations)/;

export type Tone = "ok" | "warn" | "bad";
export type Figure = { label: string; value: string; sub?: string; tone?: Tone; status?: string };
export type Meter = { label: string; value: number; text: string };
export type SectionView = { figures: Figure[]; meters?: { title: string; rows: Meter[] }; note?: string };

/* eslint-disable @typescript-eslint/no-explicit-any */
type D = any;
const n = (x: unknown) => (x == null || x === "" ? null : Number(x));
const num = (x: unknown) => (n(x) == null ? "None" : Math.round(n(x)!).toLocaleString("en-IN"));
const pct = (x: unknown) => (n(x) == null ? "Not yet" : `${n(x)}%`);
export const inr = (x: unknown) => (n(x) == null ? "None" : `${n(x)! < 0 ? "-" : ""}₹${Math.abs(Math.round(n(x)!)).toLocaleString("en-IN")}`);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const month = (iso: string | null | undefined) => (iso ? `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : "");
const lakhs = (x: unknown) => (n(x) == null ? "None" : `₹${(n(x)! / 100000).toLocaleString("en-IN", { maximumFractionDigits: 1 })} lakh`);

export function viewOf(section: OverviewSection, d: D, minimum = 75): SectionView {
  switch (section) {
    case "students": {
      const f = d.fees ?? {};
      const att = n(d.attendance_30d);
      return {
        figures: [
          { label: "Students", value: num(d.students), sub: d.campuses > 1 ? `${d.campuses} campuses` : undefined },
          { label: "Attendance, last 30 days", value: pct(att), ...(att != null && att < minimum ? { tone: "warn" as Tone, status: `Below ${minimum}%` } : {}) },
          { label: "Pass rate this year", value: pct(d.results?.pass_pct), sub: d.results?.marks ? `Published marks at 35% or more, average ${pct(d.results?.average_pct)}` : "No published marks yet" },
          { label: "Fees collected this year", value: pct(f.collected_pct), sub: `${inr(f.collected_year)} of ${inr(f.billed_year)}` },
          { label: "Fee dues", value: inr(f.dues), sub: `${inr(f.overdue)} overdue, ${inr(f.overdue_90)} over 90 days`,
            ...(n(f.overdue_90)! > 0 ? { tone: "warn" as Tone, status: "Overdue" } : {}) },
        ],
        meters: (d.enrolment ?? []).length ? { title: "Enrolment this year", rows: (d.enrolment as D[]).slice(0, 12).map((e) => ({ label: e.name, value: Number(e.students), text: num(e.students) })) } : undefined,
      };
    }
    case "hr": {
      const a = d.attendance_today ?? {};
      const present = Number(a.present ?? 0) + Number(a.half_day ?? 0) + Number(a.late ?? 0);
      const marked = Object.values(a).reduce((s: number, v) => s + Number(v), 0);
      const p = d.payroll ?? {};
      const st = d.statutory ?? {};
      return {
        figures: [
          { label: "Headcount", value: num(d.headcount) },
          { label: "Present today", value: num(present), sub: `${num(a.absent ?? 0)} absent, ${num(Math.max(0, Number(d.headcount ?? 0) - marked))} not marked` },
          { label: "On leave today", value: num(d.on_leave_today), sub: `${num(d.leave_pending)} requests waiting` },
          { label: p.month ? `Payroll cost, ${month(p.month)}` : "Payroll cost", value: p.month ? inr(p.cost) : "No run yet",
            sub: p.month ? `${num(p.employees)} people, net pay ${inr(p.net)}${p.paid ? ", paid" : ", not paid yet"}` : undefined },
          { label: "Statutory dues pending", value: inr(st.pending),
            sub: Object.keys(st.by_kind ?? {}).length ? Object.entries(st.by_kind).map(([k, v]) => `${k.toUpperCase()} ${inr(v)}`).join(", ") : "All paid",
            ...(n(st.overdue)! > 0 ? { tone: "bad" as Tone, status: `${inr(st.overdue)} past due date` } : { tone: "ok" as Tone, status: "Nothing past due" }) },
        ],
      };
    }
    case "finance": {
      const r = d.fee_recon;
      const net = (n(d.income_month) ?? 0) - (n(d.expense_month) ?? 0);
      const netY = (n(d.income_ytd) ?? 0) - (n(d.expense_ytd) ?? 0);
      const figures: Figure[] = [
        { label: "Cash and bank", value: inr((n(d.cash) ?? 0) + (n(d.bank) ?? 0)), sub: `Bank ${inr(d.bank)}, cash ${inr(d.cash)}` },
        { label: "Receivables", value: inr(d.receivable) },
        { label: "Payables", value: inr(d.payable) },
        { label: "Surplus this month", value: inr(net), sub: `Income ${inr(d.income_month)}, expense ${inr(d.expense_month)}` },
        { label: "Surplus this financial year", value: inr(netY), sub: `Income ${inr(d.income_ytd)}, expense ${inr(d.expense_ytd)}` },
        { label: "Drafts waiting for approval", value: num(d.drafts), sub: n(d.linked_drafts) ? `${num(d.linked_drafts)} from linked products` : undefined },
      ];
      if (r && !Number(r.campuses)) {
        figures.push({ label: "Fee postings, last 30 days", value: "Not compared", sub: "No campus posts its fees to these books yet" });
      } else if (r) {
        // 0679: bills are compared too (every bill of every campus), not only the last 30 days of cash
        const billsOff = Number(r.invoices_missing) > 0;
        const off = Number(r.days_off) > 0 || Number(r.unsent) > 0 || billsOff;
        const campuses = ((r.invoice_campuses ?? []) as { campus: string; invoices: number; missing: number }[])
          .filter((c) => Number(c.missing) > 0).map((c) => `${c.campus}: ${num(c.missing)} of ${num(c.invoices)} bills`).join("; ");
        figures.push({ label: "Fee postings", value: billsOff ? "Not reconciled" : off ? `${num(r.days_off)} days differ` : "Match",
          sub: billsOff ? `Bills not in Finance as they are: ${campuses} (gap ${inr(r.invoice_gap)})`
            : off ? `Last 30 days: difference ${inr(r.difference)}, ${num(r.unsent)} not yet sent`
            : `CampusTwin bills and fees agree with the Finance books${Number(r.waiting) ? `, ${num(r.waiting)} waiting for approval` : ""}`,
          tone: off ? "warn" : "ok", status: billsOff ? "Not reconciled" : off ? "Check reconciliation" : "Reconciled" });
      }
      return {
        figures,
        meters: { title: "Income and expense", rows: [
          { label: "Income this month", value: Math.max(0, n(d.income_month) ?? 0), text: lakhs(d.income_month) },
          { label: "Expense this month", value: Math.max(0, n(d.expense_month) ?? 0), text: lakhs(d.expense_month) },
          { label: "Income this year", value: Math.max(0, n(d.income_ytd) ?? 0), text: lakhs(d.income_ytd) },
          { label: "Expense this year", value: Math.max(0, n(d.expense_ytd) ?? 0), text: lakhs(d.expense_ytd) },
        ] },
        note: Number(d.books) > 1 ? `${d.books} sets of books added together.` : undefined,
      };
    }
    case "ops": {
      const h = d.hostel ?? {};
      const occ = Number(h.beds) > 0 ? Math.round((100 * Number(h.occupied)) / Number(h.beds)) : null;
      return {
        figures: [
          ...(Number(h.beds) > 0 ? [{ label: "Hostel occupancy", value: `${occ}%`, sub: `${num(h.occupied)} of ${num(h.beds)} beds in ${num(h.hostels)} hostels` }] : []),
          ...(Number(d.mess?.bills) + Number(d.mess?.last_month_bills) > 0
            ? [{ label: `Mess bills, ${month(d.mess?.month)}`, value: inr(d.mess?.amount), sub: `${num(d.mess?.bills)} bills, last month ${inr(d.mess?.last_month_amount)}` }] : []),
          ...(Number(d.transport?.riders) > 0 ? [{ label: "Transport riders", value: num(d.transport?.riders), sub: `${num(d.transport?.routes)} routes` }] : []),
          { label: "Open maintenance requests", value: num(d.maintenance?.open),
            ...(Number(d.maintenance?.overdue) > 0 ? { tone: "warn" as Tone, status: `${num(d.maintenance.overdue)} past due` } : {}) },
          { label: "Open work orders", value: num(d.work_orders?.open),
            ...(Number(d.work_orders?.overdue) > 0 ? { tone: "warn" as Tone, status: `${num(d.work_orders.overdue)} overdue` } : {}) },
          ...(Number(d.stock?.items) > 0 ? [{ label: "Stock below reorder level", value: num(d.stock?.below_reorder), sub: `of ${num(d.stock?.items)} items`,
            ...(Number(d.stock?.below_reorder) > 0 ? { tone: "warn" as Tone, status: "Reorder" } : {}) }] : []),
        ],
      };
    }
    case "desk":
      return {
        figures: [
          { label: "Open requests", value: num(d.open), sub: `${num(d.new_7d)} new in 7 days` },
          { label: "Past SLA", value: num(d.overdue), ...(Number(d.overdue) > 0 ? { tone: "warn" as Tone, status: "Past SLA" } : { tone: "ok" as Tone, status: "On time" }) },
        ],
        meters: (d.by_inbox ?? []).length ? { title: "Open by product inbox", rows: (d.by_inbox as D[]).map((b) => ({ label: PRODUCT_NAME[b.product] ?? b.product, value: Number(b.open), text: `${num(b.open)}${Number(b.overdue) ? `, ${num(b.overdue)} past SLA` : ""}` })) } : undefined,
        note: "We don't count confidential, anonymous, committee and grievance cases here.",
      };
    case "placement": {
      const [cur, prev] = (d.seasons ?? []) as D[];
      const s = (x: D | undefined, b: number) => x && Number(x.batch) === b ? x : undefined;
      const now = s(cur, Number(d.batch)) ?? null;
      const last = s(now ? prev : cur, Number(d.batch) - 1) ?? null;
      const fig = (x: D | null, b: number): Figure[] => !x || !Number(x.students) ? [] : [
        { label: `Placed, batch ${b}`, value: x ? pct(x.placement_pct) : "No students", sub: x ? `${num(x.placed)} of ${num(x.students)} students` : undefined },
        { label: `Offers, batch ${b}`, value: x ? num(x.offers) : "None", sub: x ? `${num(x.accepted)} accepted` : undefined },
        { label: `Median CTC, batch ${b}`, value: x && x.median_ctc != null ? lakhs(x.median_ctc) : "Not yet", sub: x && x.salaries ? `${num(x.salaries)} verified salaries` : undefined },
      ];
      const figures = [...fig(now, Number(d.batch)), ...fig(last, Number(d.batch) - 1)];
      return { figures: figures.length ? figures : [{ label: "Placement", value: "No students yet", sub: `Batches ${Number(d.batch) - 1} and ${d.batch}` }] };
    }
    case "alumni":
      return {
        figures: [
          { label: "Members", value: num(d.members), sub: `${num(d.pending)} waiting for verification` },
          { label: "Engaged", value: pct(d.engaged_pct), sub: `${num(d.engaged)} took part in events, mentoring, giving or jobs` },
          { label: "Donations this financial year", value: inr(d.donations?.received), sub: `${num(d.donations?.gifts)} gifts from ${num(d.donations?.donors)} donors` },
        ],
      };
    case "links": {
      const bad = Number(d.dead) > 0, failing = Number(d.failing) > 0;
      return {
        figures: [
          { label: "Links on", value: `${num(d.links_on)} of ${num(d.links)}` },
          { label: "Events, last 24 hours", value: num(d.events_24h), sub: `${num(d.done_24h)} delivered` },
          { label: "Failed events", value: num(Number(d.failing ?? 0) + Number(d.dead ?? 0)),
            sub: `${num(d.failing)} retrying, ${num(d.dead)} stopped`,
            tone: bad ? "bad" : failing ? "warn" : "ok", status: bad ? "Needs attention" : failing ? "Retrying" : "All delivered" },
        ],
      };
    }
  }
}
