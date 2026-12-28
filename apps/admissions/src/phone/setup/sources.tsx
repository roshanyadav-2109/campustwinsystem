import { SourceMark } from "@/components/dash/marks";
import { SOURCE_KIND_NAME } from "@/lib/leads";
import { PhoneGroup } from "@/phone/list";
import { PhoneSheetRow, PhoneMark } from "@/phone/setup/sheet-row";

type Row = { id: number; name: string; kind: string; is_active: boolean };
/** Sources on a phone: how many enquiries each brought. */
export function PhoneSources({ rows, count, sheet }: { rows: Row[]; count: (name: string) => number; sheet: (id: number) => React.ReactNode }) {
  return (
    <PhoneGroup>
      {rows.map((r) => (
        <PhoneSheetRow key={r.id} name={r.name} mark={<PhoneMark><SourceMark kind={r.kind} name={r.name} size={22} /></PhoneMark>} small={<span>{SOURCE_KIND_NAME[r.kind] ?? r.kind}{r.is_active ? "" : ", not used"}</span>}
          end={<><span className="text-[16px] font-semibold tabular-nums">{count(r.name).toLocaleString("en-IN")}</span><span className="text-cx-muted">enquiries</span></>}>{sheet(r.id)}</PhoneSheetRow>
      ))}
    </PhoneGroup>
  );
}
