import Link from "next/link";
import { messScope, MEALS, MEAL_LABEL, monthStart, monthLabel, prevMonth, nextMonth, rupees } from "@/lib/mess/data";
import { fmtDate, todayIST } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveCaterer } from "../actions";
import { Hidden, MessFrame, NoMess } from "../parts";

export const metadata = { title: "Caterer" };

type Caterer = { id: number; vendor_id: number | null; name: string; rate_breakfast: number; rate_lunch: number; rate_snacks: number; rate_dinner: number; from_date: string; to_date: string | null };
type Line = { on_date: string; meal: string; students: number; guests: number; heads: number; rate: number | null; amount: number; caterer: string | null };
const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;

// The mess's caterer (contractor): per-head rates per meal, and the month's statement from heads served (scans and ticks, plus
// guests; closed meals left out). Print it or download it for the caterer and accounts; the caterer's own invoice is entered in Finance.
export default async function CatererPage({ searchParams }: { searchParams: Promise<{ m?: string; month?: string }> }) {
  const sp = await searchParams;
  const s = await messScope(sp);
  if (!s.mess) return <><PageHeader title="Caterer" /><NoMess /></>;
  const month = sp.month && /^\d{4}-\d{2}-01$/.test(sp.month) ? sp.month : monthStart(todayIST());
  const [{ data: c }, { data: st }, { data: v }] = await Promise.all([
    s.ldb.rpc("ops_mess_caterers", { p_mess: s.mess.unit_id }),
    s.ldb.rpc("ops_mess_vendor_statement", { p_mess: s.mess.unit_id, p_month: month }),
    s.isHead ? s.ldb.rpc("ops_mess_vendor_choices") : Promise.resolve({ data: [] }),
  ]);
  const caterers = (c ?? []) as Caterer[];
  const lines = (st ?? []) as Line[];
  const vendors = (v ?? []) as { id: number; name: string }[];
  const now = caterers.find((x) => !x.to_date) ?? caterers[0];
  const tot = (k: "students" | "guests" | "heads" | "amount") => lines.reduce((n, l) => n + Number(l[k] ?? 0), 0);
  const byMeal = MEALS.map(([k, l]) => ({ k, l, heads: lines.filter((x) => x.meal === k).reduce((n, x) => n + x.heads, 0), amount: lines.filter((x) => x.meal === k).reduce((n, x) => n + Number(x.amount), 0) }));
  const q = `m=${s.mess.unit_id}&month=${month}`;
  return (
    <>
      <PageHeader title="Caterer" sub={now ? `${now.name}: breakfast ${rupees(now.rate_breakfast)}, lunch ${rupees(now.rate_lunch)}, snacks ${rupees(now.rate_snacks)}, dinner ${rupees(now.rate_dinner)} a head.` : "No caterer set."}>
        <Link href={`/mess/caterer?m=${s.mess.unit_id}&month=${prevMonth(month)}`} className={btnGhost}>Month before</Link>
        <Link href={`/mess/caterer?m=${s.mess.unit_id}&month=${nextMonth(month)}`} className={btnGhost}>Next month</Link>
      </PageHeader>
      <MessFrame s={s} at="/caterer" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <Section title={`Statement, ${monthLabel(month)}`} right={<span className="flex gap-2">
            <a href={`/print/mess-statement?${q}`} target="_blank" rel="noopener noreferrer" className={btnGhost}>Print</a>
            <a href={`/print/mess-statement/csv?${q}`} className={btnGhost}>Download</a></span>}>
            {lines.length ? (
              <>
                <div className="mb-3 grid grid-cols-2 gap-2 text-[13px] sm:grid-cols-4">
                  {byMeal.map((b) => <div key={b.k} className="rounded-md border border-cx-line px-3 py-2"><p className="text-cx-muted">{b.l}</p><p className="font-medium tabular-nums text-cx-text">{b.heads} heads</p><p className="tabular-nums text-cx-text-2">{rupees(b.amount)}</p></div>)}
                </div>
                <p className="text-[13.5px] text-cx-text">{tot("heads")} heads ({tot("students")} students, {tot("guests")} guests): <span className="font-semibold">{rupees(tot("amount"))}</span></p>
                {lines.some((l) => l.rate === null) && <p className="mt-1 text-[12.5px] text-cx-bad">Some days have no caterer rate: set the caterer from an earlier date.</p>}
              </>
            ) : <Empty>No meals served this month yet.</Empty>}
          </Section>
          <Section title="Contracts" flush>
            {caterers.length ? (
              <Table head={[{ label: "Caterer" }, { label: "From" }, { label: "Breakfast", right: true }, { label: "Lunch", right: true }, { label: "Snacks", right: true }, { label: "Dinner", right: true }]}>
                {caterers.map((x) => (
                  <tr key={x.id}>
                    <td className={td}>{x.name}</td>
                    <td className={td}>{fmtDate(x.from_date)}{x.to_date ? ` to ${fmtDate(x.to_date)}` : ""}</td>
                    {[x.rate_breakfast, x.rate_lunch, x.rate_snacks, x.rate_dinner].map((r, i) => <td key={i} className={`${td} text-right tabular-nums`}>{rupees(r)}</td>)}
                  </tr>
                ))}
              </Table>
            ) : <Empty>No caterer yet.</Empty>}
          </Section>
        </div>
        {s.isHead ? (
          <Section title="Set the caterer" desc="A new contract from a date ends the one before it.">
            <ActionForm action={saveCaterer} className="space-y-2.5">
              <Hidden name="mess" value={s.mess.unit_id} />
              {vendors.length > 0 && <div><label className={labelCls} htmlFor="cv">Vendor</label>
                <select id="cv" name="vendor" className={inputCls} defaultValue={now?.vendor_id ?? ""}><option value="">Not in the vendor list</option>{vendors.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>}
              <div><label className={labelCls} htmlFor="cn">Name{vendors.length ? " (if not a vendor)" : ""}{!vendors.length && <Req />}</label><input id="cn" name="name" maxLength={120} required={!vendors.length} defaultValue={now && !now.vendor_id ? now.name : ""} className={inputCls} /></div>
              <div className="grid grid-cols-2 gap-2">
                {MEALS.map(([k]) => (
                  <div key={k}><label className={labelCls} htmlFor={`cr-${k}`}>{MEAL_LABEL[k]} a head (Rs)<Req /></label>
                    <input id={`cr-${k}`} name={`rate_${k}`} type="number" required min={0} step="0.5" defaultValue={now ? Number(now[`rate_${k}` as keyof Caterer] ?? 0) : 0} className={inputCls} /></div>
                ))}
              </div>
              <div><label className={labelCls} htmlFor="cfd">From<Req /></label><input id="cfd" name="from" type="date" required defaultValue={month} className={inputCls} /></div>
              <Submit className={`${btnPrimary} w-full`} pending="Saving">Save caterer</Submit>
            </ActionForm>
          </Section>
        ) : <Section><p className="text-[13px] text-cx-text-2">The mess head or the office sets the caterer.</p></Section>}
      </div>
    </>
  );
}
