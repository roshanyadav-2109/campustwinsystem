import { Face } from "@/components/who";
import { PhoneRow } from "@/phone/list";

type Line = { id: number; name: string; how: string; pay: string };
/** Staff salaries on a phone: the person, how they are paid, the pay at the right; a press opens the history. */
export function PhoneSalaries({ rows }: { rows: Line[] }) {
  return <ul className="-mx-4">{rows.map((r) => <PhoneRow key={r.id} mark={<Face id={r.id} size={42} />} href={`/payroll/pay?e=${r.id}`} name={r.name} small={<span>{r.how}</span>} end={r.pay && <span className="text-[14px] font-semibold tabular-nums">{r.pay}</span>} />)}</ul>;
}
