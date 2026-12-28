import Link from "next/link";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { aiOf, AI_ABOUT, AI_NAME, rupees, short, type AiFeature } from "@/lib/ai";
import { AiOffer, FeatureToggle, isWaiting, RechargeForm } from "@/components/ai-offer";
import { Water } from "@/components/water";
import { Coin } from "@/components/coins";
import { Icon } from "@/components/icons";
import { Panel } from "@/components/panel";
import { when } from "@/lib/leads";
import { PageHeader, Section, Table, td, tdHide, Empty, Chip, btnGhost, btnPrimary } from "@/components/ui";
import { BarChart } from "@/components/dash/charts";

export const metadata = { title: "AI wallet" };
export const dynamic = "force-dynamic";

type Month = { feature: string; uses: number; tokens: number; free_tokens: number; seconds: number; paise: number };
type Line = { id: number; at: string; kind: "use" | "recharge" | "refund"; feature: string | null; tokens: number; free_tokens: number; seconds: number; paise: number; balance_after: number; note: string | null; by_name: string | null };
const OPEN: Record<AiFeature, string> = { ai_calling: "/ai/calling", call_summary: "/ai/summaries", call_first: "/queue", ready_reply: "/leads" };
const COLUMN = { ai_calling: "blue", call_summary: "aqua", call_first: "gold", ready_reply: "violet" } as const;
const n = (x: number) => x.toLocaleString("en-IN");
const amount = (l: { tokens: number; seconds: number }) => l.seconds ? `${n(Math.ceil(l.seconds / 60))} min` : l.tokens ? `${n(l.tokens)} tokens` : "";

/** One summary block: title, the number, what it means, on light water that fills the block. */
function Sum({ title, value, unit, children, water }: { title: string; value: string; unit: string; children: React.ReactNode; water: React.ReactNode }) {
  return (
    <section className="edge relative flex min-h-[164px] overflow-hidden rounded-xl bg-white p-5">
      {water}
      <div className="relative flex min-w-0 flex-1 flex-col">
        <h2 className="text-[15px] font-normal">{title}</h2>
        <p className="mt-1 flex items-baseline gap-1.5 text-[23px] font-semibold leading-8 tracking-[-0.02em] tabular-nums">{value}<span className="text-[14px] font-normal tracking-normal">{unit}</span></p>
        <div className="mt-auto flex flex-wrap justify-between gap-x-4 gap-y-1 pt-3 text-[13px] tabular-nums">{children}</div>
      </div>
    </section>
  );
}
// What the AI features used, in tokens and in money, so the college sees what it gets for what it pays. The features themselves are here too, with the ones not switched on yet.
export default async function AiBalance() {
  const ctx = await requireHead();
  const [s, { data }] = await Promise.all([aiOf(ctx), loose(ctx.db).rpc("ai_statement", { p_org: ctx.org.id })]);
  const st = data as { month: Month[]; days: { day: string; tokens: number }[]; lines: Line[] } | null ?? { month: [], days: [], lines: [] };
  const free = s.free_left ?? 0, daily = s.free_daily ?? 0;
  const got = st.month.reduce((a, m) => a + m.tokens, 0), freeGot = st.month.reduce((a, m) => a + m.free_tokens, 0), paid = st.month.reduce((a, m) => a + m.paise, 0);
  const most = Math.max(0, ...st.month.map((m) => m.tokens));
  return (
    <div>
      <PageHeader title="AI wallet"><Panel button="Recharge" title="Recharge wallet" className={btnPrimary}><RechargeForm s={s} /></Panel></PageHeader>
      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <section className="edge relative flex min-h-[164px] flex-col overflow-hidden rounded-xl bg-white p-5">
          <h2 className="text-[15px] font-normal">Balance</h2>
          <p className="mt-1 text-[23px] font-semibold leading-8 tracking-[-0.02em] tabular-nums">{rupees(s.balance_paise ?? 0)}</p>
          <p className="mt-auto flex items-center gap-2 pt-4 text-[14px] font-medium tabular-nums"><Coin kind="token" size={24} />{short(s.tokens_left ?? 0)} tokens</p>
          <span aria-hidden="true" className="absolute -bottom-6 -right-4 rotate-[-14deg]"><Coin kind="rupee" size={124} /></span>
        </section>
        <Sum title="Free today" value={n(free)} unit="tokens left" water={<Water tone="aqua" level={daily ? free / daily : 0} />}><p>{n(daily)} every day</p></Sum>
        <section className="edge flex min-h-[164px] justify-between gap-5 rounded-xl bg-white p-5">
          <div className="flex min-w-0 flex-col">
            <h2 className="text-[15px] font-normal">Used this month</h2>
            <p className="mt-1 flex items-baseline gap-1.5 text-[23px] font-semibold leading-8 tracking-[-0.02em] tabular-nums">{n(got)}<span className="text-[14px] font-normal tracking-normal">tokens</span></p>
            <p className="mt-auto pt-3 text-[13px] tabular-nums">{n(freeGot)} free</p><p className="text-[13px] tabular-nums">{n(got - freeGot)} for {rupees(paid)}</p>
          </div>
          <ul className="flex gap-2.5">
            {(Object.keys(AI_ABOUT) as AiFeature[]).map((f) => {
              const used = st.month.find((m) => m.feature === f)?.tokens ?? 0;
              return (
                <li key={f} className="flex w-9 flex-col items-center gap-2" title={`${AI_NAME[f]}: ${n(used)} tokens`}>
                  <span className="text-[12px] tabular-nums">{short(used)}</span>
                  <span className="relative w-full flex-1 overflow-hidden rounded-md bg-[#f1f3f8]"><Water tone={COLUMN[f]} level={most ? used / most : 0} /></span>
                  <Icon name={AI_ABOUT[f].icon} size={18} /><span className="sr-only">{AI_NAME[f]}</span>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
      <ul className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {(Object.keys(AI_ABOUT) as AiFeature[]).map((f) => {
          const on = s.features.includes(f);
          return (
            <li key={f} className="edge flex flex-col rounded-xl bg-white p-5">
              <div className="flex items-start justify-between"><Icon name={AI_ABOUT[f].icon} size={32} className={on ? "text-cx-blue" : "text-cx-text-2"} /><FeatureToggle f={f} s={s} /></div>
              <p className="mt-4 text-[15px] font-semibold">{AI_NAME[f]}</p><p className="mb-4 mt-0.5 flex-1 text-[13px] text-cx-text-2">{isWaiting(f, s) ? "Starts when the recharge is added" : AI_ABOUT[f].gets[0]}</p>
              {on ? <Link href={OPEN[f]} className={btnGhost}>Open</Link> : <AiOffer f={f} className={btnGhost}>See price</AiOffer>}
            </li>
          );
        })}
      </ul>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Tokens used"><BarChart labels={st.days.map((d) => d.day)} series={[{ name: "Tokens", colour: "#3b63ea", values: st.days.map((d) => d.tokens) }]} /></Section>
        <Section title="What you got this month" flush>
          {st.month.length ? (
            <Table head={[{ label: "Feature" }, { label: "Times", right: true }, { label: "Used", right: true, hide: true }, { label: "Paid", right: true }]}>
              {st.month.map((m) => <tr key={m.feature}><td className={`${td} font-medium`}><span className="flex items-center gap-2.5"><span className="flex text-cx-blue"><Icon name={AI_ABOUT[m.feature as AiFeature]?.icon ?? "sparkle"} size={20} /></span>{AI_NAME[m.feature] ?? m.feature}</span></td><td className={`${td} text-right tabular-nums`}>{n(m.uses)}</td><td className={`${tdHide} text-right tabular-nums`}>{amount(m)}</td><td className={`${td} text-right font-semibold tabular-nums`}>{m.paise ? rupees(m.paise) : "Free"}</td></tr>)}
            </Table>
          ) : <Empty>Nothing used this month</Empty>}
        </Section>
      </div>
      <Section title="Statement" flush className="mt-4">
        {st.lines.length ? (
          <Table head={[{ label: "What" }, { label: "When", hide: true }, { label: "Who", hide: true }, { label: "Used", right: true, hide: true }, { label: "Amount", right: true }, { label: "Balance", right: true, hide: true }]}>
            {st.lines.map((l) => (
              <tr key={l.id}>
                <td className={td}>{l.kind === "recharge" ? <Chip tone="ok">Recharge</Chip> : <span className="font-medium">{AI_NAME[l.feature ?? ""] ?? l.feature}{l.kind === "refund" ? ", given back" : ""}</span>}<span className="block text-[12.5px] text-cx-muted md:hidden">{when(l.at)}</span></td>
                <td className={`${tdHide} whitespace-nowrap text-cx-text-2`}>{when(l.at)}</td>
                <td className={tdHide}>{l.by_name}</td>
                <td className={`${tdHide} text-right tabular-nums`}>{amount(l)}</td>
                <td className={`${td} text-right font-medium tabular-nums ${l.paise > 0 ? "text-cx-ok" : ""}`}>{l.paise === 0 ? "Free" : `${l.paise > 0 ? "+" : "-"}${rupees(Math.abs(l.paise))}`}</td>
                <td className={`${tdHide} text-right tabular-nums`}>{rupees(l.balance_after)}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No entries yet</Empty>}
      </Section>
    </div>
  );
}
