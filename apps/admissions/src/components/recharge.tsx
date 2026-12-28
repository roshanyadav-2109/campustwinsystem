"use client";
import { useState } from "react";
import { Submit } from "@/components/action-form";
import { Coin, TurningCoin } from "@/components/coins";
import { Icon } from "@/components/icons";
import { btnPrimary } from "@/components/ui";
import { rupees, short } from "@/lib/money-short";

// Recharge sheet: the balance, the amount with what it brings, four ready amounts, and the button at the foot.
export function Recharge({ balance, tokens, rate, asked }: { balance: number; tokens: number; rate: number; asked: number }) {
  const [v, setV] = useState("5000"), amount = Number(v) || 0, ok = amount >= 100 && amount <= 1_000_000, gets = Math.floor((amount * 100_000) / rate);
  return (
    <>
      <div className="edge relative overflow-hidden rounded-xl bg-white p-5">
        <p className="text-[15px]">Balance</p>
        <p className="mt-1 text-[23px] font-semibold leading-8 tracking-[-0.02em] tabular-nums">{rupees(balance)}</p>
        <p className="mt-5 flex items-center gap-2 text-[14px] font-medium tabular-nums"><Coin kind="token" size={24} />{short(tokens)} tokens</p>
        <span className="absolute -bottom-6 -right-2"><TurningCoin size={132} /></span>
      </div>
      {asked > 0 && <p role="status" className="mt-3 rounded-lg bg-[#fff0df] px-4 py-3 text-[13.5px]">{rupees(asked)} requested, added once it is paid</p>}

      <label htmlFor="ai-amount" className="mt-6 block text-[14px]">Amount</label>
      <span className={`mt-2 flex h-[60px] items-center gap-2 rounded-lg border bg-[#f4f6fa] px-4 focus-within:bg-white ${ok ? "border-[#e1e5ee] focus-within:border-cx-blue" : "border-cx-bad"}`}>
        <span className="text-[24px] font-semibold text-cx-text-2">₹</span>
        <input id="ai-amount" inputMode="numeric" autoComplete="off" required maxLength={9} value={amount ? amount.toLocaleString("en-IN") : ""} placeholder="0" onChange={(e) => setV(e.target.value.replace(/\D/g, "").slice(0, 7))} className="min-w-0 flex-1 border-0 bg-transparent text-[24px] font-semibold tracking-[-0.02em] tabular-nums !outline-none" />
        <span aria-live="polite" className="flex shrink-0 items-center gap-2 text-[14px] font-medium tabular-nums">{ok && <><Coin kind="token" size={22} />{short(gets)}</>}</span>
      </span>
      <input type="hidden" name="rupees" value={amount} />
      {!ok && <p className="mt-2 text-[13px] text-cx-bad">From ₹100 to ₹10,00,000</p>}
      <div className="mt-3 grid grid-cols-2 gap-3">
        {[1000, 5000, 10000, 25000].map((r) => {
          const on = amount === r;
          return (
            <button key={r} type="button" aria-pressed={on} onClick={() => setV(String(r))} className={`relative rounded-lg border px-4 py-3.5 text-left tabular-nums ${on ? "border-cx-blue bg-[#eef3ff]" : "border-cx-edge bg-white hover:bg-cx-hover"}`}>
              <span className="block text-[16px] font-semibold">₹{r.toLocaleString("en-IN")}</span>
              <span className="mt-1.5 flex items-center gap-1.5 text-[13px]"><Coin kind="token" size={18} />{short(Math.floor((r * 100_000) / rate))}</span>
              {on && <span className="absolute right-3 top-3 flex h-5 w-5 items-center justify-center rounded-full bg-cx-blue text-white"><Icon name="check" size={12} /></span>}
            </button>
          );
        })}
      </div>

      <div className="mt-auto pt-6">
        <div className="flex items-center justify-between pb-4 text-[14.5px]"><span>New balance</span><b className="flex items-center gap-2 font-semibold tabular-nums"><Coin kind="note" size={22} />{rupees(balance + (ok ? amount * 100 : 0))}</b></div>
        <Submit className={`${btnPrimary} !h-12 w-full !rounded-lg !text-[15px]`} pending="Sending">{`Request ₹${amount.toLocaleString("en-IN")}`}</Submit>
      </div>
    </>
  );
}
