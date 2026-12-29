import { Jobs, Pic, type Job } from "@/components/pic";
import { Kpi, Section, Empty } from "@/components/ui";
import { PairBars, GREEN } from "@/components/charts";
import { Key, OUT, Split } from "@/components/split";
import { PhoneGroup, PhoneRow } from "@/phone/list";
import type { PicName } from "@/lib/pictures";

type Entry = { id: number; number: string | null; label: string; kind: string; pic: PicName; cancelled: boolean; who: string; date: string; amount: string };
/** Home on a phone: what to do first, then the money, then the latest entries. */
export function PhoneHome(p: {
  jobs: Job[]; notices: React.ReactNode; nameBank: React.ReactNode; m: { fig: (n: number) => string; tiny: (n: number) => string }; months: { key: string; label: string; a: number; b: number }[];
  cashTotal: number; inBank: number; inHand: number; thisM: { a: number; b: number }; owedToUs: number; late: number; overdue: number; entries: Entry[]; drafted: { href: string; n: number } | null;
}) {
  const { m } = p;
  return (
    <div className="space-y-3">
      <h1 className="sr-only">Home</h1>
      {p.notices}
      <Kpi label="Cash and bank" value={m.fig(p.cashTotal)} pic="wallet" href="/bank"><Split a={p.inBank} b={p.inHand} an="Bank" bn="Cash" fmt={m.tiny} /></Kpi>
      <Jobs items={p.jobs} />
      <div className="grid grid-cols-2 gap-2">
        {([["Money in", p.thisM.a, "in", "/receipts"], ["Money out", p.thisM.b, "out", "/payments"]] as const).map(([l, v, pic, href]) => (
          <a key={l} href={href} className="edge flex min-w-0 flex-col rounded-xl bg-white p-3.5"><Pic name={pic} size={36} /><span className="mt-2 text-[14px]">{l}</span><b className="truncate text-[18px] font-bold tabular-nums">{v ? m.fig(v) : "N/A"}</b><span className="text-[12.5px] text-cx-muted">This month</span></a>
        ))}
      </div>
      {p.owedToUs > 0 && <Kpi label="Owed to you" value={m.fig(p.owedToUs)} pic="clock" href="/invoices?show=overdue"><Split a={p.owedToUs - p.late} b={p.late} an="On time" bn={`${p.overdue} late`} bad fmt={m.tiny} /></Kpi>}
      {p.months.some((x) => x.a || x.b) && <Section title="Money in and out"><PairBars rows={p.months.slice(-6)} label="Money in and out" fmt={m.tiny} width={380} height={230} /><p className="mt-2 flex gap-5 text-[13px]"><Key ink={GREEN}>Money in</Key><Key ink={OUT}>Money out</Key></p></Section>}
      <PhoneGroup title="Latest entries" right={p.drafted && <a href={p.drafted.href} className="text-[13px] font-medium text-cx-link">{p.drafted.n} drafts</a>}>
        {p.entries.length ? p.entries.map((e) => <PhoneRow key={e.id} href={`/v/${e.id}`} mark={<Pic name={e.pic} size={40} />} name={e.who || e.label} small={<span>{e.label}, {e.date}</span>}
          end={<b className={`text-[14.5px] font-semibold tabular-nums ${e.cancelled ? "text-cx-muted line-through" : e.kind === "receipt" ? "text-[#0b8a3e]" : e.kind === "payment" ? "text-cx-bad" : ""}`}>{e.amount}</b>} />) : <li><Empty pic="receipt">No entries yet</Empty></li>}
      </PhoneGroup>
      {p.nameBank}
    </div>
  );
}
