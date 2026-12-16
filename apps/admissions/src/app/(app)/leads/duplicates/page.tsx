import Link from "next/link";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Table, td, Empty, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { mergeLeads } from "../actions";

export const metadata = { title: "Duplicates" };
export const dynamic = "force-dynamic";

type Pair = { a_id: number; a_no: string; a_name: string; b_id: number; b_no: string; b_name: string; why: string };

// Possible duplicates in the current cycle (same phone or email). Merging keeps the older enquiry, moves the whole timeline to it,
// fills its empty fields from the other, and closes the other as a duplicate (nothing is deleted).
export default async function Duplicates() {
  const ctx = await requireHead();
  const { data } = await loose(ctx.db).rpc("duplicates", { p_org: ctx.org.id });
  const rows = (data ?? []) as Pair[];
  return (
    <div className="max-w-[960px]">
      <PageHeader title="Duplicates" sub="Enquiries in this cycle that share a phone or an email. Merge when they are the same person; leave siblings alone." />
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Keep (older)" }, { label: "Merge into it" }, { label: "Why" }, { label: "" }]}>
            {rows.map((r) => (
              <tr key={`${r.a_id}-${r.b_id}`}>
                <td className={td}><Link href={`/leads/${r.a_id}`} className={linkCls}>{r.a_name}</Link><span className="block text-[12.5px] text-cx-muted">{r.a_no}</span></td>
                <td className={td}><Link href={`/leads/${r.b_id}`} className={linkCls}>{r.b_name}</Link><span className="block text-[12.5px] text-cx-muted">{r.b_no}</span></td>
                <td className={td}>{r.why}</td>
                <td className={`${td} text-right`}>
                  <ActionForm action={mergeLeads}>
                    <input type="hidden" name="keep" value={r.a_id} /><input type="hidden" name="drop" value={r.b_id} />
                    <Submit className={btnGhost} pending="Merging">Merge</Submit>
                  </ActionForm>
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No duplicates found.</Empty>}
      </Section>
    </div>
  );
}
