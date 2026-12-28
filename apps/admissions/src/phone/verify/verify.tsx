import { when } from "@/lib/leads";
import { Chip } from "@/components/ui";
import { PhoneGroup, PhoneRow } from "@/phone/list";

type Row = { application_id: number; app_no: string; full_name: string | null; programme: string | null; waiting: number; oldest: string | null };
/** Documents to check on a phone. */
export function PhoneVerify({ rows }: { rows: Row[] }) {
  return (
    <PhoneGroup>
      {rows.map((r) => <PhoneRow key={r.application_id} href={`/applications/${r.application_id}`} name={r.full_name ?? "Unnamed"} small={<span>{r.programme ?? r.app_no}</span>}
        end={<>{r.waiting > 0 && <Chip tone="warn">{r.waiting === 1 ? "1 file" : `${r.waiting} files`}</Chip>}<span className="text-cx-muted">{when(r.oldest)}</span></>} />)}
    </PhoneGroup>
  );
}
