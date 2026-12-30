import { Face } from "@/components/who";
import { Chip } from "@/components/ui";
import { inr } from "@/lib/payroll";
import { PhoneGroup, PhoneRow } from "@/phone/list";

type Slip = { payslip_id: number; code: string; full_name: string; gross: number; deduction: number; net: number; lop_days: number; held?: boolean | null };
type Total = { dimension: string; name: string | null; employees: number | null; gross: number | null; deduction: number | null; net: number | null; employer_cost: number | null };
const rs = (n: number | null) => (n == null ? "N/A" : `₹${inr(n)}`);

/** Payslips on a phone: the person, what they take home at the right; a press opens the payslip. */
export function PhonePayslips({ rows }: { rows: Slip[] }) {
  return (
    <PhoneGroup title="Payslips">
      {rows.map((s) => <PhoneRow key={s.payslip_id} mark={<Face id={s.code} size={42} />} href={`/print/payslip/${s.payslip_id}`} name={s.full_name} small={<span>{rs(s.gross)} less {rs(s.deduction)}</span>} below={Number(s.lop_days) > 0 && <span className="block text-[13px] text-cx-text-2">{s.lop_days} unpaid {Number(s.lop_days) === 1 ? "day" : "days"}</span>} end={<><b className="text-[15px] font-semibold tabular-nums">{rs(s.net)}</b>{s.held && <Chip tone="warn">On hold</Chip>}</>} />)}
    </PhoneGroup>
  );
}
export function PhoneTotals({ rows }: { rows: Total[] }) {
  return (
    <PhoneGroup title="Totals by department and place">
      {rows.map((t, i) => <PhoneRow key={i} name={t.dimension === "total" ? "Total" : t.name ?? "No name"} mark={<span className="hidden" />} small={<span>{t.employees ?? "Fewer than 3"} people, cost to you {rs(t.employer_cost)}</span>} below={<span className="block text-[13px] text-cx-text-2">{rs(t.gross)} less {rs(t.deduction)}</span>} end={<b className="text-[15px] font-semibold tabular-nums">{rs(t.net)}</b>} />)}
    </PhoneGroup>
  );
}
