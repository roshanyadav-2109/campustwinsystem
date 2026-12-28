"use client";
import { useState } from "react";
import { Submit } from "@/components/action-form";
import { Coin } from "@/components/coins";
import { btnPrimary } from "@/components/ui";
import { rupees, short } from "@/lib/money-short";

// Recharge sheet: the wallet as a card, one large amount in the middle, what it brings, and the button at the foot.
export function Recharge({ balance, tokens, rate, asked }: { balance: number; tokens: number; rate: number; asked: number }) {
  const [v, setV] = useState("5000"), amount = Number(v) || 0, ok = amount >= 100 && amount <= 1_000_000, gets = Math.floor((amount * 100_000) / rate);
  return (
    <>
      <div className="wallet-card relative overflow-hidden rounded-2xl p-5 text-white">
        <p className="text-[13px] text-white/85">Balance</p>
        <p className="mt-1 text-[34px] font-semibold leading-10 tracking-[-0.03em] tabular-nums">{rupees(balance)}</p>
        <p className="mt-6 flex items-center gap-2 text-[14px] font-medium"><Coin kind="token" size={22} />{short(tokens)} tokens</p>
        <span aria-hidden="true" className="absolute -bottom-7 -right-5 rotate-[-14deg]"><Coin kind="rupee" size={128} /></span>
      </div>
      {asked > 0 && <p role="status" className="mt-3 rounded-lg bg-[#fff0df] px-4 py-3 text-[13.5px]">{rupees(asked)} requested, added once it is paid</p>}

      <div className="flex flex-1 flex-col items-center justify-center py-8">
        <label htmlFor="ai-amount" className="text-[13.5px] text-cx-text-2">Add to wallet</label>
        <span className="mt-1 flex items-baseline justify-center border-b-2 border-[#dfe5ef] px-3 pb-1 focus-within:border-cx-blue">
          <span className="mr-1.5 text-[34px] font-semibold text-cx-text-2">₹</span>
          <input id="ai-amount" inputMode="numeric" autoComplete="off" required maxLength={9} value={amount ? amount.toLocaleString("en-IN") : ""} placeholder="0" onChange={(e) => setV(e.target.value.replace(/\D/g, "").slice(0, 7))}
            style={{ width: `${Math.max(2, (amount ? amount.toLocaleString("en-IN") : "0").length) * 0.555 + 0.12}em` }} className="border-0 bg-transparent text-center text-[52px] font-semibold leading-[60px] tracking-[-0.03em] tabular-nums !outline-none" />
        </span>
        <input type="hidden" name="rupees" value={amount} />
        <p aria-live="polite" className="mt-4 flex h-9 items-center gap-2 text-[15px] font-medium">{ok ? <><Coin kind="token" size={24} />{short(gets)} tokens</> : <span className="text-[13.5px] font-normal text-cx-bad">From ₹100 to ₹10,00,000</span>}</p>
        <div className="mt-6 grid w-full grid-cols-4 gap-2">
          {[1000, 5000, 10000, 25000].map((r) => (
            <button key={r} type="button" aria-pressed={amount === r} onClick={() => setV(String(r))} className={`h-11 rounded-lg text-[14px] font-semibold tabular-nums ${amount === r ? "bg-[#dfe7fe] text-[#1a36a8]" : "bg-[#f0f2f6] hover:bg-[#e8ebf1]"}`}>₹{r.toLocaleString("en-IN")}</button>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between border-t border-cx-line pb-4 pt-4 text-[14px]"><span className="text-cx-text-2">New balance</span><b className="font-semibold tabular-nums">{rupees(balance + (ok ? amount * 100 : 0))}</b></div>
      <Submit className={`${btnPrimary} !h-12 w-full !rounded-lg !text-[15px] !font-semibold`} pending="Sending">{`Request ₹${amount.toLocaleString("en-IN")}`}</Submit>
    </>
  );
}
