import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Table, td, tdHide, Empty, Chip, btnGhost } from "@/components/ui";
import { Student } from "@/components/people";
import { ActionForm, Submit } from "@/components/action-form";
import { mergeLeads } from "../actions";
import { onPhone } from "@/phone/on-phone";
import { PhoneDuplicates } from "@/phone/leads/duplicates";

export const metadata = { title: "Duplicates" };
export const dynamic = "force-dynamic";

type Pair = { a_id: number; a_no: string; a_name: string; b_id: number; b_no: string; b_name: string; why: string };

// Possible duplicates in the current cycle (same phone or email). Merging keeps the older enquiry, moves the whole timeline to it,
// fills its empty fields from the other, and closes the other as a duplicate (nothing is deleted).
export default async function Duplicates() {
  const ctx = await requireHead();
  const { data } = await loose(ctx.db).rpc("duplicates", { p_org: ctx.org.id });
  const rows = (data ?? []) as Pair[];
  const who = (id: number, no: string, name: string) => <Student href={`/leads/${id}`} name={name} small={no} />;
  const merge = (r: Pair) => (
    <ActionForm action={mergeLeads}>
      <input type="hidden" name="keep" value={r.a_id} /><input type="hidden" name="drop" value={r.b_id} />
      <Submit className={btnGhost} pending="Merging">Merge</Submit>
    </ActionForm>
  );
  const phone = await onPhone();
  return (
    <div className="space-y-4">
      <PageHeader title="Duplicates" back={{ href: "/leads", label: "All enquiries" }} />
      {phone && rows.length ? <PhoneDuplicates rows={rows} merge={merge} /> : <Section title={rows.length ? `${rows.length} to check` : undefined} right={rows.length ? <Chip tone="warn">Merge only the same person, not siblings</Chip> : undefined} flush>
        {rows.length ? (
          <Table head={[{ label: "Keep (older)" }, { label: "Merge into it", hide: true }, { label: "Why", hide: true }, { label: <span className="sr-only">Merge</span>, right: true }]}>
            {rows.map((r) => (
              <tr key={`${r.a_id}-${r.b_id}`}>
                <td className={`${td} max-w-[220px]`}>{who(r.a_id, r.a_no, r.a_name)}<div className="mt-2 md:hidden">{who(r.b_id, r.b_no, r.b_name)}</div></td>
                <td className={tdHide}>{who(r.b_id, r.b_no, r.b_name)}</td>
                <td className={tdHide}><Chip tone="warn">{r.why}</Chip></td>
                <td className={`${td} text-right`}>{merge(r)}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No duplicates found</Empty>}
      </Section>}
    </div>
  );
}
