import Link from "next/link";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { aiOf, AI_ABOUT, AI_NAME, rupees, type AiFeature } from "@/lib/ai";
import { AiOffer, RechargeForm } from "@/components/ai-offer";
import { Icon } from "@/components/icons";
import { Panel } from "@/components/panel";
import { when } from "@/lib/leads";
import { PageHeader, Section, Table, td, tdHide, Empty, Chip, Meter, btnGhost, btnPrimary } from "@/components/ui";
import { AiMark } from "@/components/ai-parts";
import { BarChart } from "@/components/dash/charts";

export const metadata = { title: "AI wallet" };
export const dynamic = "force-dynamic";

type Month = { feature: string; uses: number; tokens: number; free_tokens: number; seconds: number; paise: number };
type Line = { id: number; at: string; kind: "use" | "recharge" | "refund"; feature: string | null; tokens: number; free_tokens: number; seconds: number; paise: number; balance_after: number; note: string | null; by_name: string | null };
const OPEN: Record<AiFeature, string> = { ai_calling: "/ai/calling", call_summary: "/ai/summaries", call_first: "/queue", ready_reply: "/leads" };
const n = (x: number) => x.toLocaleString("en-IN");
const amount = (l: { tokens: number; seconds: number }) => l.seconds ? `${n(Math.ceil(l.seconds / 60))} min` : l.tokens ? `${n(l.tokens)} tokens` : "";

// What the AI features used, in tokens and in money, so the college sees what it gets for what it pays. The features themselves are here too, with the ones not switched on yet.
export default async function AiBalance() {
  const ctx = await requireHead();
  const [s, { data }] = await Promise.all([aiOf(ctx), loose(ctx.db).rpc("ai_statement", { p_org: ctx.org.id })]);
  const st = data as { month: Month[]; days: { day: string; tokens: number }[]; lines: Line[] } | null ?? { month: [], days: [], lines: [] };
  const free = s.free_left ?? 0, daily = s.free_daily ?? 0;
  const got = st.month.reduce((a, m) => a + m.tokens, 0), freeGot = st.month.reduce((a, m) => a + m.free_tokens, 0), paid = st.month.reduce((a, m) => a + m.paise, 0);
  return (
    <div>
      <PageHeader title="AI wallet"><Panel button="Recharge" title="Recharge wallet" className={btnPrimary}><RechargeForm s={s} /></Panel></PageHeader>
      <div className="mb-4 grid gap-4 md:grid-cols-3">
        <Section><p className="text-[13px] text-cx-text-2">Balance</p><p className="mt-1 text-[28px] font-semibold leading-9 tracking-[-0.02em] tabular-nums">{rupees(s.balance_paise ?? 0)}</p><p className="mt-1 text-[13px] text-cx-text-2">About {n(s.tokens_left ?? 0)} tokens</p></Section>
        <Section><p className="text-[13px] text-cx-text-2">Free today</p><p className="mb-3 mt-1 text-[28px] font-semibold leading-9 tracking-[-0.02em] tabular-nums">{n(free)}<span className="text-[15px] font-normal text-cx-muted"> tokens left</span></p><Meter value={daily - free} of={daily} label={`${n(daily - free)} of ${n(daily)} free tokens used today`} /></Section>
        <Section><p className="text-[13px] text-cx-text-2">This month</p><p className="mt-1 text-[28px] font-semibold leading-9 tracking-[-0.02em] tabular-nums">{n(got)}<span className="text-[15px] font-normal text-cx-muted"> tokens</span></p><p className="mt-1 text-[13px] text-cx-text-2">{n(freeGot)} free, {rupees(paid)} paid</p></Section>
      </div>
      <ul className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {(Object.keys(AI_ABOUT) as AiFeature[]).map((f) => {
          const on = s.features.includes(f), asked = s.asked?.includes(f);
          return (
            <li key={f} className="edge flex flex-col rounded-xl bg-white p-5">
              <div className="flex items-start justify-between"><span className={`flex h-11 w-11 items-center justify-center rounded-lg ${on ? "ai-tile text-white" : "bg-[#eff1f5] text-cx-text-2"}`}><Icon name={AI_ABOUT[f].icon} size={22} /></span><Chip tone={on ? "ok" : asked ? "warn" : "off"}>{on ? "On" : asked ? "Requested" : "Off"}</Chip></div>
              <p className="mt-4 text-[15px] font-semibold">{AI_NAME[f]}</p><p className="mb-4 mt-0.5 flex-1 text-[13px] text-cx-text-2">{AI_ABOUT[f].gets[0]}</p>
              {on ? <Link href={OPEN[f]} className={btnGhost}>Open</Link> : <AiOffer f={f} className={btnGhost}>{asked ? "See request" : "Switch on"}</AiOffer>}
            </li>
          );
        })}
      </ul>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Tokens used"><BarChart labels={st.days.map((d) => d.day)} series={[{ name: "Tokens", colour: "#2784ee", values: st.days.map((d) => d.tokens) }]} /></Section>
        <Section title="What you got this month" flush>
          {st.month.length ? (
            <Table head={[{ label: "Feature" }, { label: "Times", right: true }, { label: "Used", right: true, hide: true }, { label: "Paid", right: true }]}>
              {st.month.map((m) => <tr key={m.feature}><td className={`${td} font-medium`}><span className="flex items-center gap-2.5"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#e3effe] text-cx-blue"><AiMark size={16} /></span>{AI_NAME[m.feature] ?? m.feature}</span></td><td className={`${td} text-right tabular-nums`}>{n(m.uses)}</td><td className={`${tdHide} text-right tabular-nums`}>{amount(m)}</td><td className={`${td} text-right font-semibold tabular-nums`}>{m.paise ? rupees(m.paise) : "Free"}</td></tr>)}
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
