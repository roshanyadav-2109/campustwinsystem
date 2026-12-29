import Link from "next/link";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { aiOf, AI_ABOUT, AI_NAME, rupees, short, type AiFeature } from "@/lib/ai";
import { AiOffer, FeatureToggle, isWaiting, RechargeForm } from "@/components/ai-offer";
import { Water } from "@/components/water";
import { Coin, TurningCoin } from "@/components/coins";
import { TwoLists, UsedBlock, UsedTable, type Period } from "@/components/wallet-parts";
import { Icon } from "@/components/icons";
import { Panel } from "@/components/panel";
import { when } from "@/lib/leads";
import { PageHeader, Section, Table, td, tdHide, Empty, Chip, btnGhost, btnPrimary } from "@/components/ui";
import { BarChart } from "@/components/dash/charts";

export const metadata = { title: "AI wallet" };
export const dynamic = "force-dynamic";

type Line = { id: number; at: string; kind: "use" | "refund"; feature: string | null; tokens: number; seconds: number; paise: number; balance_after: number; by_name: string | null };
type Paid = { id: number; at: string; paise: number; gst_paise: number; balance_after: number; ref: string | null; by_name: string | null };
type Statement = { periods: Period[]; days: { day: string; tokens: number }[]; uses: Line[]; recharges: Paid[]; waiting: { at: string; paise: number; gst_paise: number; by_name: string | null } | null };
const OPEN: Record<AiFeature, string> = { ai_calling: "/ai/calling", call_summary: "/ai/summaries", call_first: "/queue", ready_reply: "/leads" };
const COLUMN = { ai_calling: "blue", call_summary: "aqua", call_first: "gold", ready_reply: "violet" } as const;
const n = (x: number) => x.toLocaleString("en-IN");
const amount = (l: { tokens: number; seconds: number }) => l.seconds ? `${n(Math.ceil(l.seconds / 60))} min` : l.tokens ? `${n(l.tokens)} tokens` : "";

/** GST and what was paid in all, for one recharge. */
const Tax = ({ paise, gst, waiting }: { paise: number; gst: number; waiting?: boolean }) => <><td className={`${tdHide} tabular-nums`}>{gst > 0 ? rupees(gst) : "None"}</td><td className={`${tdHide} tabular-nums`}>{waiting ? "Not yet" : rupees(paise + gst)}</td></>;

// What the AI features used, in tokens and in money, so the college sees what it gets for what it pays. The features themselves are here too, with the ones not switched on yet.
export default async function AiBalance() {
  const ctx = await requireHead();
  const [s, { data }] = await Promise.all([aiOf(ctx), loose(ctx.db).rpc("ai_statement", { p_org: ctx.org.id })]);
  const st = (data as Statement | null) ?? { periods: [], days: [], uses: [], recharges: [], waiting: null };
  const features = (Object.keys(AI_ABOUT) as AiFeature[]).map((key) => ({ key, name: AI_NAME[key]!, icon: AI_ABOUT[key].icon, tone: COLUMN[key] }));
  const taxed = [...st.recharges, ...(st.waiting ? [st.waiting] : [])].some((r) => r.gst_paise > 0);
  const free = s.free_left ?? 0, daily = s.free_daily ?? 0;
  return (
    <div>
      <PageHeader title="AI wallet"><Panel button="Recharge" title="Recharge wallet" className={btnPrimary}><RechargeForm s={s} /></Panel></PageHeader>
      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <section className="edge relative flex min-h-[164px] flex-col overflow-hidden rounded-xl bg-white p-5">
          <h2 className="text-[15px] font-normal">Balance</h2>
          <p className="mt-1 text-[23px] font-semibold leading-8 tracking-[-0.02em] tabular-nums">{rupees(s.balance_paise ?? 0)}</p>
          <p className="mt-auto flex items-center gap-2 pt-4 text-[14px] font-medium tabular-nums"><Coin kind="token" size={24} />{short(s.tokens_left ?? 0)} tokens</p>
          <span className="absolute -bottom-5 -right-2"><TurningCoin size={136} /></span>
        </section>
        <section className="edge relative flex min-h-[164px] flex-col overflow-hidden rounded-xl bg-white p-5">
          <Water tone="aqua" level={daily ? free / daily : 0} />
          <h2 className="relative text-[15px] font-normal">Free today</h2>
          <p className="relative mt-1 text-[23px] font-semibold leading-8 tracking-[-0.02em] tabular-nums">{n(free)}<span className="sr-only"> tokens left</span></p>
          <p className="relative mt-auto flex items-center gap-2 pt-4 text-[14px] font-medium tabular-nums"><Coin kind="token" size={24} />of {short(daily)}</p>
        </section>
        <UsedBlock periods={st.periods} features={features} />
      </div>
      <ul className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {(Object.keys(AI_ABOUT) as AiFeature[]).map((f) => {
          const on = s.features.includes(f);
          return (
            <li key={f} className="edge flex flex-col rounded-xl bg-white p-5">
              <div className="flex items-start justify-between"><Icon name={AI_ABOUT[f].icon} size={32} className={on ? "text-cx-blue" : "text-cx-text-2"} /><FeatureToggle f={f} s={s} /></div>
              <p className="mt-4 text-[15px] font-semibold">{AI_NAME[f]}</p><p className="mb-5 mt-1.5 flex-1 text-[13.5px] leading-[21px]">{isWaiting(f, s) ? "Starts when the recharge is added" : AI_ABOUT[f].about}</p>
              <div className="flex gap-2.5 [&>*]:flex-1">{on && <Link href={OPEN[f]} className={btnGhost}>Open</Link>}<AiOffer f={f} plain className={btnGhost}>{on ? "Details" : "See price"}</AiOffer></div>
            </li>
          );
        })}
      </ul>
      <div className="grid gap-4 xl:grid-cols-[3fr_2fr]">
        <Section title="Used" flush><UsedTable periods={st.periods} features={features} /></Section>
        <Section title="Tokens each day"><BarChart labels={st.days.map((d) => d.day)} series={[{ name: "Tokens", colour: "#3b63ea", values: st.days.map((d) => d.tokens) }]} /></Section>
      </div>
      <TwoLists tabs={[
        ["Recharge history", st.recharges.length || st.waiting ? (
          <Table key="r" head={[{ label: "Recharge" }, ...(taxed ? [{ label: "GST", hide: true }, { label: "Paid", hide: true }] : []), { label: "When" }, { label: "Who", hide: true }, { label: "Reference", hide: true }, { label: "Status" }, { label: "Balance after", right: true, hide: true }]}>
            {st.waiting && <tr><td className={`${td} font-semibold tabular-nums`}>{rupees(st.waiting.paise)}</td>{taxed && <Tax paise={st.waiting.paise} gst={st.waiting.gst_paise} waiting />}<td className={`${td} whitespace-nowrap`}>{when(st.waiting.at)}</td><td className={tdHide}>{st.waiting.by_name}</td><td className={tdHide} /><td className={td}><Chip tone="warn">Waiting</Chip></td><td className={tdHide} /></tr>}
            {st.recharges.map((l) => (
              <tr key={l.id}>
                <td className={`${td} font-semibold tabular-nums`}>{rupees(l.paise)}</td>{taxed && <Tax paise={l.paise} gst={l.gst_paise} />}<td className={`${td} whitespace-nowrap`}>{when(l.at)}</td><td className={tdHide}>{l.by_name}</td><td className={tdHide}>{l.ref}</td>
                <td className={td}><Chip tone="ok">Added</Chip></td><td className={`${tdHide} text-right tabular-nums`}>{rupees(l.balance_after)}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty key="r">No recharge yet</Empty>],
        ["Usage", st.uses.length ? (
          <Table key="u" head={[{ label: "What" }, { label: "When", hide: true }, { label: "Who", hide: true }, { label: "Used", right: true, hide: true }, { label: "Amount", right: true }, { label: "Balance after", right: true, hide: true }]}>
            {st.uses.map((l) => (
              <tr key={l.id}>
                <td className={td}><span className="font-medium">{AI_NAME[l.feature ?? ""] ?? l.feature}{l.kind === "refund" ? ", given back" : ""}</span><span className="block text-[12.5px] text-cx-muted md:hidden">{when(l.at)}</span></td>
                <td className={`${tdHide} whitespace-nowrap text-cx-text-2`}>{when(l.at)}</td>
                <td className={tdHide}>{l.by_name}</td>
                <td className={`${tdHide} text-right tabular-nums`}>{amount(l)}</td>
                <td className={`${td} text-right font-medium tabular-nums ${l.paise > 0 ? "text-cx-ok" : ""}`}>{l.paise === 0 ? "Free" : `${l.paise > 0 ? "+" : "-"}${rupees(Math.abs(l.paise))}`}</td>
                <td className={`${tdHide} text-right tabular-nums`}>{rupees(l.balance_after)}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty key="u">Nothing used yet</Empty>],
      ]} />
    </div>
  );
}
