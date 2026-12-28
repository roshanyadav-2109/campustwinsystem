import { PhoneGroup, PhoneRow } from "@/phone/list";
import { SourceMark } from "@/components/dash/marks";
import { Round } from "@/phone/selection/act-row";

type Row = { platform: string; key: string; label: string; leads: number; applied: number; admitted: number };
/** Which ad brought them, on a phone. */
export function PhoneAds({ rows }: { rows: Row[] }) {
  return (
    <PhoneGroup>
      {rows.map((r) => (
        <PhoneRow key={`${r.platform}:${r.key}`} name={r.label} mark={<Round><SourceMark kind="other" name={r.platform} size={22} /></Round>}
          small={<span>{r.leads} enquiries, {r.applied} applied</span>} end={<><b className="text-[15px] tabular-nums text-[#0f7f50]">{r.admitted}</b><span className="text-cx-muted">admitted</span></>} />
      ))}
    </PhoneGroup>
  );
}
