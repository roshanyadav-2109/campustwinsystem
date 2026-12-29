import { askAi } from "@/app/(app)/actions";
import { getCtx } from "@/lib/context";
import { aiOf, AI_ABOUT, AI_NAME, rupees, type AiFeature, type AiState } from "@/lib/ai";
import { AiToggle } from "@/components/ai-toggle";
import { ActionForm } from "@/components/action-form";
import { AiMark } from "@/components/ai-parts";
import { Coin } from "@/components/coins";
import { Icon } from "@/components/icons";
import { Recharge } from "@/components/recharge";
import { Panel } from "@/components/panel";
import { btnGhost } from "@/components/ui";

/** Add money to the wallet. The request reaches Eternity; the money shows once it is paid. */
export function RechargeForm({ s, f }: { s: AiState; f?: AiFeature }) {
  return <ActionForm action={askAi} className="flex min-h-full flex-col">{f && <input type="hidden" name="feature" value={f} />}<Recharge balance={s.balance_paise ?? 0} tokens={s.tokens_left ?? 0} rate={s.paise_per_1000_tokens ?? 50} asked={s.asked_paise ?? 0} gst={Number(s.gst_pct ?? 0)} askedGst={s.asked_gst_paise ?? 0} /></ActionForm>;
}

/** The switch of one feature, for the main account. */
export function FeatureToggle({ f, s }: { f: AiFeature; s: AiState }) {
  return <AiToggle f={f} name={AI_NAME[f]} on={s.features.includes(f)} waiting={!!s.asked?.includes(f)} funded={(s.balance_paise ?? 0) > 0}><RechargeForm s={s} f={f} /></AiToggle>;
}
export const isWaiting = (f: AiFeature, s: AiState) => !s.features.includes(f) && !!s.asked?.includes(f);

const H = ({ children }: { children: string }) => <h3 className="mb-3 mt-6 text-[15px] font-semibold">{children}</h3>;
/** What a feature does, its price and the wallet, with its switch. */
export function BuyFeature({ f, s }: { f: AiFeature; s: AiState }) {
  const a = AI_ABOUT[f], rate = s.paise_per_1000_tokens ?? 50;
  const rows: [string, React.ReactNode][] = a.paid === "minute"
    ? [["Charged", "For each minute of the call"], ["Rate for a minute", "To be confirmed"], ["Monthly fee", "None"], ["Paid from", "Wallet"]]
    : [["Charged", "For the tokens used"], ["1,000 tokens", rupees(rate)], ["Example, 10,000 tokens", rupees(rate * 10)], ["Free every day", `${(s.free_daily ?? 0).toLocaleString("en-IN")} tokens`], ["Monthly fee", "None"], ["Paid from", "Wallet"]];
  return (
    <div className="flex min-h-full flex-col">
      <div className="flex items-start gap-4"><Icon name={a.icon} size={48} className="shrink-0 text-cx-blue" /><p className="text-[14.5px] leading-6">{a.about}</p></div>
      {isWaiting(f, s) && <p role="status" className="mt-4 rounded-lg bg-[#fff0df] px-4 py-3 text-[13.5px]">Starts when the recharge is added</p>}
      <H>How it works</H>
      <ol className="space-y-3.5">{a.steps.map((x, i) => <li key={x} className="flex items-start gap-3 text-[14.5px] leading-6"><span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-cx-blue text-[12.5px] font-semibold text-white">{i + 1}</span>{x}</li>)}</ol>
      <H>What you get</H>
      <ul className="space-y-3">{a.gets.map((g) => <li key={g} className="flex items-start gap-3 text-[14.5px] leading-6"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#16a765] text-white"><Icon name="check" size={13} /></span>{g}</li>)}</ul>
      <H>Price</H>
      <dl className="rounded-lg bg-[#f4f6fa] px-4 text-[14px]">{rows.map(([k, v]) => <div key={k} className="flex items-center justify-between gap-4 border-b border-[#e3e7ef] py-3 last:border-0"><dt>{k}</dt><dd className="text-right font-semibold tabular-nums">{v}</dd></div>)}</dl>
      <div className="sticky bottom-0 mt-auto bg-white pt-5 shadow-[0_20px_0_#fff]">
        <div className="edge flex items-center justify-between gap-4 rounded-lg px-4 py-3.5">
          <span className="flex items-center gap-2.5 text-[14.5px]"><Coin kind="note" size={24} />Wallet<b className="font-semibold tabular-nums">{rupees(s.balance_paise ?? 0)}</b></span>
          <span className="flex items-center gap-2.5 text-[14.5px]">{s.features.includes(f) ? "On" : "Switch on"}<FeatureToggle f={f} s={s} /></span>
        </div>
      </div>
    </div>
  );
}
export function NotAvailable() {
  return <div className="flex flex-col items-center gap-3 py-12 text-center"><Icon name="lock" size={40} className="text-cx-text-2" /><p className="text-[14px]">This feature is not available for your institution.</p></div>;
}

/** The button of a feature that is not switched on: it looks the same, and opens the offer (main account) or "not available" (everyone else). */
export async function AiOffer({ f, quiet, plain, className, children }: { f: AiFeature; quiet?: boolean; /** without the AI mark */ plain?: boolean; className?: string; children: React.ReactNode }) {
  const ctx = await getCtx(), s = await aiOf(ctx);
  return (
    <Panel apart title={AI_NAME[f]} className={className ?? (quiet ? "inline-flex items-center gap-1.5 text-[13px] font-medium text-cx-link hover:underline" : btnGhost)} button={<>{!plain && <AiMark />}{children}</>}>
      {ctx.isHead ? <BuyFeature f={f} s={s} /> : <NotAvailable />}
    </Panel>
  );
}
/** A whole page of a feature that is not switched on. */
export async function AiLocked({ f }: { f: AiFeature }) {
  const ctx = await getCtx(), s = await aiOf(ctx);
  return <div className="edge mx-auto max-w-[520px] rounded-xl bg-white p-7">{ctx.isHead ? <BuyFeature f={f} s={s} /> : <NotAvailable />}</div>;
}
