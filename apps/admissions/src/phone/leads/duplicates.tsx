import { PhoneGroup, PhoneRow } from "@/phone/list";

type Pair = { a_id: number; a_no: string; a_name: string; b_id: number; b_no: string; b_name: string; why: string };
/** Possible duplicates on a phone: the two enquiries together, the older one first. */
export function PhoneDuplicates({ rows, merge }: { rows: Pair[]; merge: (r: Pair) => React.ReactNode }) {
  return (
    <div className="space-y-4">
      <p className="rounded-md bg-[#fff0df] px-4 py-2.5 text-center text-[13px] text-[#a8560a]">Merge only the same person, not siblings</p>
      {rows.map((r) => (
        <PhoneGroup key={`${r.a_id}-${r.b_id}`} title={r.why}>
          <PhoneRow href={`/leads/${r.a_id}`} name={r.a_name} small={<span>{r.a_no}</span>} end={<span className="text-cx-muted">Keep</span>} />
          <PhoneRow href={`/leads/${r.b_id}`} name={r.b_name} small={<span>{r.b_no}</span>} />
          <li className="px-4 py-3 [&_button]:w-full">{merge(r)}</li>
        </PhoneGroup>
      ))}
    </div>
  );
}
