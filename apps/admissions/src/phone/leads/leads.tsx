import { SourceMark, StageChip } from "@/components/dash/marks";
import { STAGE_NAME } from "@/lib/leads";
import { PhoneGroup, PhoneRow } from "@/phone/list";

type Row = { id: number; full_name: string; stage: string; programme: { name: string } | null; source: { name: string; kind: string } | null };
/** The enquiries on a phone. */
export function PhoneLeads({ rows }: { rows: Row[] }) {
  return (
    <PhoneGroup>
      {rows.map((r) => <PhoneRow key={r.id} href={`/leads/${r.id}`} name={r.full_name} small={<>{r.source && <SourceMark kind={r.source.kind} name={r.source.name} size={14} />}<span>{r.programme?.name ?? "Programme not chosen"}</span></>} end={<StageChip stage={r.stage}>{STAGE_NAME[r.stage] ?? r.stage}</StageChip>} />)}
    </PhoneGroup>
  );
}
