import { askAi } from "@/app/(app)/actions";
import { getCtx } from "@/lib/context";
import { aiOf, AI_ABOUT, AI_NAME, rupees, type AiFeature, type AiState } from "@/lib/ai";
import { ActionForm, Submit } from "@/components/action-form";
import { AiMark } from "@/components/ai-parts";
import { Icon } from "@/components/icons";
import { Panel } from "@/components/panel";
import { btnGhost, btnPrimary, inputCls, labelCls } from "@/components/ui";

const n = (x: number) => x.toLocaleString("en-IN");
const price = (s: AiState, f: AiFeature) => (AI_ABOUT[f].paid === "minute" ? "Paid by the minute" : `${rupees(s.paise_per_1000_tokens ?? 50)} for 1,000 tokens`);

/** Add money to the wallet. The request reaches Eternity; the money shows once it is paid. */
export function RechargeForm({ s }: { s: AiState }) {
  const rate = s.paise_per_1000_tokens ?? 50;
  return (
    <ActionForm action={askAi} className="space-y-4">
      {!!s.asked_paise && <p role="status" className="rounded-md bg-[#fff0df] px-3 py-2.5 text-[13.5px]">{rupees(s.asked_paise)} requested. It is added once it is paid.</p>}
      <fieldset className="grid grid-cols-2 gap-2.5">
        <legend className={labelCls}>Amount</legend>
        {[1000, 5000, 10000, 25000].map((r, i) => (
          <label key={r} className="edge cursor-pointer rounded-lg p-3.5 text-center has-[:checked]:border-cx-blue has-[:checked]:bg-[#eef5ff]">
            <input type="radio" name="rupees" value={r} defaultChecked={i === 1} className="sr-only" />
            <span className="block text-[20px] font-semibold tabular-nums tracking-[-0.02em]">₹{n(r)}</span><span className="block text-[12.5px] text-cx-text-2">{n(Math.floor((r * 100000) / rate))} tokens</span>
          </label>
        ))}
      </fieldset>
      <div><label htmlFor="ai-other" className={labelCls}>Other amount (₹)</label><input id="ai-other" name="other" inputMode="numeric" maxLength={7} className={inputCls} /></div>
      <Submit className={`${btnPrimary} w-full`} pending="Sending">{s.asked_paise ? "Change request" : "Request recharge"}</Submit>
    </ActionForm>
  );
}

/** What a feature does, its price and the wallet, with the button that asks for it. */
export function BuyFeature({ f, s }: { f: AiFeature; s: AiState }) {
  const a = AI_ABOUT[f], asked = s.asked?.includes(f);
  return (
    <div>
      <span className="ai-tile flex h-14 w-14 items-center justify-center rounded-xl text-white"><Icon name={a.icon} size={28} /></span>
      <ul className="mt-5 space-y-3 text-[14px]">{a.gets.map((g) => <li key={g} className="flex items-center gap-3"><Icon name="check" size={15} className="text-[#16a765]" />{g}</li>)}</ul>
      <dl className="edge mt-5 divide-y divide-cx-line rounded-lg text-[13.5px]">
        <div className="flex justify-between gap-4 px-4 py-3"><dt className="text-cx-text-2">Price</dt><dd className="font-medium">{price(s, f)}</dd></div>
        <div className="flex justify-between gap-4 px-4 py-3"><dt className="text-cx-text-2">Wallet</dt><dd className="font-medium tabular-nums">{rupees(s.balance_paise ?? 0)}</dd></div>
      </dl>
      {asked ? <p role="status" className="mt-5 rounded-md bg-[#fff0df] px-3 py-3 text-center text-[13.5px] font-medium">Request sent to Eternity</p>
        : <ActionForm action={askAi} className="mt-5"><input type="hidden" name="feature" value={f} /><Submit className={`${btnPrimary} w-full`} pending="Sending">Request to switch on</Submit></ActionForm>}
      {!(s.balance_paise ?? 0) && <div className="mt-6 border-t border-cx-line pt-5"><RechargeForm s={s} /></div>}
    </div>
  );
}
export function NotAvailable() {
  return <div className="flex flex-col items-center gap-3 py-12 text-center"><span className="flex h-14 w-14 items-center justify-center rounded-lg bg-[#eff1f5] text-cx-text-2"><Icon name="lock" size={26} /></span><p className="text-[14px]">This feature is not available for your institution.</p></div>;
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
