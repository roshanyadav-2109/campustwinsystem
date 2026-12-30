import { GatewayDetailButton, type GwPayment } from "@/components/gateway-payment";
import { Chip } from "@/components/ui";
import { Face } from "@/components/who";
import { rs, fmtDate } from "@/lib/format";
import { MODE_LABEL } from "@/lib/fees";
import { MODE_SHORT } from "@/lib/mode-pic";
import { PhoneGroup, PhoneRow } from "@/phone/list";

type Row = { id: number; receipt_date: string; amount: number; mode: string; status: string; payer: { id: number; name: string } };
/** Fee receipts on a phone: who, how and when, the amount always in sight. */
export function PhoneFeeReceipts({ rows, paid }: { rows: Row[]; paid: Map<number, GwPayment> }) {
  return (
    <PhoneGroup>
      {rows.map((r) => {
        const p = paid.get(r.id);
        return (
          <PhoneRow key={r.id} href={`/print/receipt/${r.id}`} mark={<Face id={r.payer.id} size={42} />} name={r.payer.name} small={<span>{MODE_SHORT[r.mode] ?? MODE_LABEL[r.mode]}, {fmtDate(r.receipt_date)}</span>}
            end={<><b className={`text-[14.5px] font-semibold tabular-nums ${r.status === "posted" ? "text-[#0b8a3e]" : "text-cx-muted line-through"}`}>{rs(r.amount)}</b>{r.status !== "posted" && <Chip tone="bad">{r.status}</Chip>}</>}
            extra={p && <GatewayDetailButton p={p} />} />
        );
      })}
    </PhoneGroup>
  );
}
