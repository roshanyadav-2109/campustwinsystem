import { when } from "@/lib/leads";
import { ActionMark, Letter } from "@/components/dash/marks";
import { PhoneGroup, PhoneRow } from "@/phone/list";

type Q = { id: number; full_name: string; phone: string | null; programme: string | null; next_follow_up_at: string | null; bucket: string };
/** Follow-ups on a phone: the row opens the student, the round button calls. */
export function PhoneQueue({ rows, groups }: { rows: Q[]; groups: [string, string][] }) {
  return (
    <div className="space-y-4">
      {groups.map(([b, title]) => {
        const list = rows.filter((r) => r.bucket === b);
        return list.length > 0 && (
          <PhoneGroup key={b} title={title} count={list.length}>
            {list.map((r) => (
              <li key={r.id} className="flex items-center pr-4">
                <ul className="min-w-0 flex-1"><PhoneRow href={`/leads/${r.id}`} name={r.full_name} mark={<Letter name={r.full_name} size={42} />} small={<span className={b === "overdue" ? "font-medium text-cx-bad" : ""}>{b === "new" ? r.programme ?? "New enquiry" : when(r.next_follow_up_at)}</span>} /></ul>
                {r.phone && <a href={`tel:+${r.phone.length === 10 ? "91" + r.phone : r.phone}`} aria-label={`Call ${r.full_name}`}><ActionMark kind="call" size={42} /></a>}
              </li>
            ))}
          </PhoneGroup>
        );
      })}
    </div>
  );
}
