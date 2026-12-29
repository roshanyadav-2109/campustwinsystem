"use client";
import { useState } from "react";
import { Submit } from "@/components/action-form";
import { Coin, TurningCoin } from "@/components/coins";
import { Icon } from "@/components/icons";
import { btnPrimary } from "@/components/ui";
import { rupees, short } from "@/lib/money-short";

// Recharge sheet: the balance, the amount, four ready amounts, what this recharge adds, and the button at the foot.
export function Recharge({ balance, tokens, rate, asked, gst, askedGst }: { balance: number; tokens: number; rate: number; asked: number; /** GST in percent, 0 when it is not added */ gst: number; askedGst: number }) {
  const [v, setV] = useState("5000"), amount = Number(v) || 0, ok = amount >= 100 && amount <= 1_000_000, gets = Math.floor((amount * 100_000) / rate), tax = Math.round(amount * gst);
  return (
    <>
      <div className="edge relative overflow-hidden rounded-xl bg-white p-5">
        <p className="text-[15px]">Balance</p>
        <p className="mt-1 text-[23px] font-semibold leading-8 tracking-[-0.02em] tabular-nums">{rupees(balance)}</p>
        <p className="mt-5 flex items-center gap-2 text-[14px] font-medium tabular-nums"><Coin kind="token" size={24} />{short(tokens)} tokens</p>
        <span className="absolute -bottom-6 -right-2"><TurningCoin size={132} /></span>
      </div>
      {asked > 0 && <p role="status" className="mt-3 rounded-lg bg-[#fff0df] px-4 py-3 text-[13.5px]">{rupees(asked)} requested, added once {askedGst > 0 ? rupees(asked + askedGst) : "it"} is paid</p>}

      <label htmlFor="ai-amount" className="mt-6 block text-[14px]">Amount</label>
      <span className={`mt-2 flex h-[60px] items-center gap-2 rounded-lg border bg-[#f4f6fa] px-4 focus-within:bg-white ${ok ? "border-[#e1e5ee] focus-within:border-cx-blue" : "border-cx-bad"}`}>
        <span className="text-[24px] font-semibold text-cx-text-2">₹</span>
        <input id="ai-amount" inputMode="numeric" autoComplete="off" required maxLength={9} value={amount ? amount.toLocaleString("en-IN") : ""} placeholder="0" onChange={(e) => setV(e.target.value.replace(/\D/g, "").slice(0, 7))} className="min-w-0 flex-1 border-0 bg-transparent text-[24px] font-semibold tracking-[-0.02em] tabular-nums !outline-none" />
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
        {/* what this recharge adds, not what the wallet becomes (owner, 29 Dec 2026) */}
        {ok && (
          <section aria-live="polite" className="mb-4 rounded-xl bg-[#eefaf3] px-5 pb-5 pt-4">
            <h3 className="text-[14.5px] font-semibold">You are adding</h3>
            <p className="mt-3 flex flex-wrap items-center gap-x-3 tabular-nums"><Coin kind="token" size={38} /><b className="text-[25px] font-semibold leading-8 tracking-[-0.02em] text-[#0b7a43]">+{gets.toLocaleString("en-IN")}</b><span className="text-[14.5px]">tokens</span></p>
            <dl className="mt-4 space-y-2.5 text-[14px] tabular-nums">
              <div className="flex justify-between gap-4"><dt>1,000 tokens</dt><dd className="font-medium">{rupees(rate)}</dd></div>
              <div className="flex justify-between gap-4"><dt>Added to wallet</dt><dd className="font-medium text-[#0b7a43]">+{rupees(amount * 100)}</dd></div>
              {tax > 0 && <div className="flex justify-between gap-4"><dt>GST {gst}%</dt><dd className="font-medium">{rupees(tax)}</dd></div>}
              <div className="flex justify-between gap-4 text-[15px] font-semibold"><dt>You pay</dt><dd>{rupees(amount * 100 + tax)}</dd></div>
            </dl>
          </section>
        )}
        <Submit className={`${btnPrimary} !h-12 w-full !rounded-lg !text-[15px]`} pending="Sending">Request recharge</Submit>
      </div>
    </>
  );
}
