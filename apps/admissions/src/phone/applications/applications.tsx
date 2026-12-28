import { AppChip } from "@/app/(app)/applications/state";
import { PhoneGroup, PhoneRow, PhoneStrip } from "@/phone/list";

type Row = { id: number; app_no: string; full_name: string | null; status: string; last_exam_pct: number | null; result_awaited: boolean; p1: { code: string } | null };
/** The applications on a phone: the counts first, then the people. */
export function PhoneApplications({ rows, counts }: { rows: Row[]; counts: { label: string; value: number; colour: string; href: string }[] }) {
  return (
    <div className="space-y-4">
      <PhoneStrip items={counts} />
      {rows.length > 0 && (
        <PhoneGroup>
          {rows.map((r) => <PhoneRow key={r.id} href={`/applications/${r.id}`} name={r.full_name ?? "Unnamed"} small={<span>{[r.p1?.code, r.result_awaited ? "Result awaited" : r.last_exam_pct != null ? `${r.last_exam_pct}%` : ""].filter(Boolean).join(", ") || r.app_no}</span>} end={<AppChip status={r.status} />} />)}
        </PhoneGroup>
      )}
    </div>
  );
}
