"use client";
// Everything a gateway told about one payment, in a side panel: the same panel in the import preview and on the receipt that the
// import made.
import { useEffect, useState } from "react";

export type GwPayment = {
  payment_id: string; order_id: string | null; amount: number | string; currency: string | null; paid_at: string | null; method: string | null;
  payer_name: string | null; payer_email: string | null; payer_phone: string | null; fee: number | string | null;
  detail: Record<string, Record<string, unknown>> | null; raw: Record<string, unknown> | null;
};

const money = (v: unknown) => Number(v ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// a value that is only a day (midnight in India) shows no time
export const when = (v: string | null | undefined) => {
  if (!v) return "";
  const day = (Date.parse(v) + 5.5 * 3600e3) % 864e5 === 0;
  return new Date(v).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", ...(day ? {} : { hour: "numeric", minute: "2-digit" }), timeZone: "Asia/Kolkata" });
};
const MONEY_KEY = /amount|fee|gst|tds|charge|discount|interest rate$/i;

function show(key: string, v: unknown): string {
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) return when(v);
  if (typeof v === "number" && MONEY_KEY.test(key) && !/rate|percentage/i.test(key)) return money(v);
  return typeof v === "object" && v !== null ? JSON.stringify(v) : String(v);
}

function Pairs({ data }: { data: Record<string, unknown> }) {
  return (
    <dl className="grid grid-cols-[minmax(0,42%)_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[13.5px]">
      {Object.entries(data).map(([k, v]) => (
        <div key={k} className="contents"><dt className="break-words text-cx-muted">{k}</dt><dd className="break-words text-cx-text">{show(k, v)}</dd></div>
      ))}
    </dl>
  );
}

function Group({ title, data }: { title: string; data: Record<string, unknown> }) {
  return (
    <section className="mt-6">
      <h3 className="mb-2 text-[14px] font-semibold text-cx-text">{title}</h3>
      {Object.keys(data).length ? <Pairs data={data} /> : <p className="text-[13px] text-cx-faint">Not given by the gateway</p>}
    </section>
  );
}

// refunds and disputes are one small list each, by their own id
function Entries({ title, data }: { title: string; data: Record<string, unknown> }) {
  const list = Object.values(data).filter((v): v is Record<string, unknown> => !!v && typeof v === "object");
  return (
    <section className="mt-6">
      <h3 className="mb-2 text-[14px] font-semibold text-cx-text">{title}</h3>
      {list.length ? <div className="space-y-4">{list.map((v, i) => <Pairs key={i} data={v} />)}</div> : <p className="text-[13px] text-cx-faint">None</p>}
    </section>
  );
}

export function GatewayPanel({ p, onClose }: { p: GwPayment; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose]);
  const d = p.detail ?? {};
  const g = (k: string) => d[k] ?? {};
  const payment = { "Payment id": p.payment_id, ...(p.order_id ? { "Order id": p.order_id } : {}), "Amount": Number(p.amount), "Currency": p.currency ?? "INR", "Paid at": p.paid_at ?? "", ...g("payment") };
  const fees = { ...(p.fee != null && !Object.keys(g("fees")).length ? { "Gateway fee": Number(p.fee) } : {}), ...g("fees"),
    ...(g("settlement")["Net settled amount"] != null ? { "Net settled amount": g("settlement")["Net settled amount"] } : {}) };
  return (
    <div className="fixed inset-0 z-50 text-left" role="dialog" aria-modal="true" aria-label="Payment details">
      <div className="absolute inset-0 bg-black/20" onClick={onClose} />
      <aside className="absolute inset-y-0 right-0 flex w-[460px] max-w-full flex-col overflow-y-auto overflow-x-hidden bg-white shadow-[0_16px_48px_rgba(0,0,0,0.18)]">
        <div className="flex items-start gap-3 px-6 pt-6">
          <div className="min-w-0">
            <p className="text-[24px] font-semibold tabular-nums text-cx-text">{money(p.amount)}</p>
            <p className="break-all text-[13px] text-cx-muted">{p.payment_id}</p>
          </div>
          <button type="button" autoFocus onClick={onClose} className="ml-auto rounded-[8px] px-2 py-1 text-[13px] hover:bg-cx-raised">Close</button>
        </div>
        <div className="px-6 pb-10">
          <Group title="Payment" data={payment} />
          <Group title="Method" data={{ ...(p.method ? { "Method": p.method } : {}), ...g("method") }} />
          <Group title="Paid by" data={{ ...(p.payer_name ? { "Name": p.payer_name } : {}), ...(p.payer_email ? { "Email": p.payer_email } : {}), ...(p.payer_phone ? { "Phone": p.payer_phone } : {}), ...g("payer") }} />
          <Group title="Fees and tax" data={fees} />
          <Group title="Settlement" data={g("settlement")} />
          <Entries title="Refunds" data={g("refunds")} />
          <Entries title="Disputes" data={g("disputes")} />
          <Group title="Notes and UDF fields" data={g("notes")} />
          <details className="mt-6">
            <summary className="cursor-pointer text-[14px] font-semibold text-cx-text">Raw data</summary>
            <pre className="mt-2 max-h-[420px] overflow-auto whitespace-pre-wrap break-all rounded-[8px] bg-cx-raised p-3 text-[12px] leading-5 text-cx-text-2">{JSON.stringify(p.raw ?? {}, null, 2)}</pre>
          </details>
        </div>
      </aside>
    </div>
  );
}

export function GatewayDetailButton({ p, label = "Gateway details" }: { p: GwPayment; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" className="font-medium text-cx-link hover:underline">{label}</button>
      {open && <GatewayPanel p={p} onClose={() => setOpen(false)} />}
    </>
  );
}
