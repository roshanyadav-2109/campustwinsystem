import { askAi } from "@/app/(app)/actions";
import { getCtx } from "@/lib/context";
import { aiOf, AI_ABOUT, AI_NAME, rupees, type AiFeature, type AiState } from "@/lib/ai";
import { AiToggle } from "@/components/ai-toggle";
import { ActionForm } from "@/components/action-form";
import { AiMark } from "@/components/ai-parts";
import { Icon } from "@/components/icons";
import { Recharge } from "@/components/recharge";
import { Panel } from "@/components/panel";
import { btnGhost } from "@/components/ui";

const price = (s: AiState, f: AiFeature) => (AI_ABOUT[f].paid === "minute" ? "Paid by the minute" : `${rupees(s.paise_per_1000_tokens ?? 50)} for 1,000 tokens`);

/** Add money to the wallet. The request reaches Eternity; the money shows once it is paid. */
export function RechargeForm({ s, f }: { s: AiState; f?: AiFeature }) {
  return <ActionForm action={askAi} className="flex min-h-full flex-col">{f && <input type="hidden" name="feature" value={f} />}<Recharge balance={s.balance_paise ?? 0} tokens={s.tokens_left ?? 0} rate={s.paise_per_1000_tokens ?? 50} asked={s.asked_paise ?? 0} /></ActionForm>;
}

/** The switch of one feature, for the main account. */
export function FeatureToggle({ f, s }: { f: AiFeature; s: AiState }) {
  return <AiToggle f={f} name={AI_NAME[f]} on={s.features.includes(f)} waiting={!!s.asked?.includes(f)} funded={(s.balance_paise ?? 0) > 0}><RechargeForm s={s} f={f} /></AiToggle>;
}
export const isWaiting = (f: AiFeature, s: AiState) => !s.features.includes(f) && !!s.asked?.includes(f);

/** What a feature does, its price and the wallet, with its switch. */
export function BuyFeature({ f, s }: { f: AiFeature; s: AiState }) {
  const a = AI_ABOUT[f];
  return (
    <div>
      <div className="flex items-center justify-between gap-4"><Icon name={a.icon} size={44} className="text-cx-blue" /><FeatureToggle f={f} s={s} /></div>
      <ul className="mt-5 space-y-3 text-[14px]">{a.gets.map((g) => <li key={g} className="flex items-center gap-3"><Icon name="check" size={15} className="text-[#16a765]" />{g}</li>)}</ul>
      <dl className="edge mt-5 divide-y divide-cx-line rounded-lg text-[13.5px]">
        <div className="flex justify-between gap-4 px-4 py-3"><dt className="text-cx-text-2">Price</dt><dd className="font-medium">{price(s, f)}</dd></div>
        <div className="flex justify-between gap-4 px-4 py-3"><dt className="text-cx-text-2">Wallet</dt><dd className="font-medium tabular-nums">{rupees(s.balance_paise ?? 0)}</dd></div>
      </dl>
      {isWaiting(f, s) && <p role="status" className="mt-4 rounded-md bg-[#fff0df] px-4 py-3 text-[13.5px]">Starts when the recharge is added</p>}
    </div>
  );
}
export function NotAvailable() {
  return <div className="flex flex-col items-center gap-3 py-12 text-center"><Icon name="lock" size={40} className="text-cx-text-2" /><p className="text-[14px]">This feature is not available for your institution.</p></div>;
}

/** The button of a feature that is not switched on: it looks the same, and opens the offer (main account) or "not available" (everyone else). */
export async function AiOffer({ f, quiet, className, children }: { f: AiFeature; quiet?: boolean; className?: string; children: React.ReactNode }) {
  const ctx = await getCtx(), s = await aiOf(ctx);
  return (
    <Panel apart title={AI_NAME[f]} className={className ?? (quiet ? "inline-flex items-center gap-1.5 text-[13px] font-medium text-cx-link hover:underline" : btnGhost)} button={<><AiMark />{children}</>}>
      {ctx.isHead ? <BuyFeature f={f} s={s} /> : <NotAvailable />}
    </Panel>
  );
}
/** A whole page of a feature that is not switched on. */
export async function AiLocked({ f }: { f: AiFeature }) {
  const ctx = await getCtx(), s = await aiOf(ctx);
  return <div className="edge mx-auto max-w-[520px] rounded-xl bg-white p-7">{ctx.isHead ? <BuyFeature f={f} s={s} /> : <NotAvailable />}</div>;
}
