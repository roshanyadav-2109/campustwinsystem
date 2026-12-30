import { Pic } from "@/components/pic";
import { Chip } from "@/components/ui";
import { PhoneGroup, PhoneRow } from "@/phone/list";
import { nameAndNo } from "@/components/people";
import type { PicName } from "@/lib/pictures";

/** Receipts, payments, invoices, bills on a phone: who, when, how much; a chip only when something needs a look. */
export function PhoneVouchers({ rows, pic, colour, empty }: { rows: { id: number; name: string; number: string; date: string; status: string; amount: string; left: number; late: boolean }[]; pic: PicName; colour: string; empty: React.ReactNode }) {
  if (!rows.length) return <section className="edge rounded-xl bg-white">{empty}</section>;
  return (
    <PhoneGroup>
      {rows.map((v) => (
        <PhoneRow key={v.id} href={`/v/${v.id}`} mark={nameAndNo(v.name)[1] ? undefined : <Pic name={pic} size={40} />} name={v.name} small={<span>{v.number}, {v.date}</span>}
          end={<><b className={`text-[14.5px] font-semibold tabular-nums ${v.status === "posted" ? colour : "text-cx-muted"}`}>{v.amount}</b>{v.status !== "posted" ? <Chip tone={v.status === "cancelled" ? "bad" : "warn"}>{v.status === "cancelled" ? "Cancelled" : "Draft"}</Chip> : v.late ? <Chip tone="bad">Late</Chip> : null}</>} />
      ))}
    </PhoneGroup>
  );
}
