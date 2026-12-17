import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Table, td, Empty, inputCls, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { headers } from "next/headers";
import { savePartner } from "./actions";
import { PartnerFields, type Partner } from "./fields";

export const metadata = { title: "Partners" };
export const dynamic = "force-dynamic";

// Agents and education consultants (1058): they add students in their own portal and see only their own students and commission.
export default async function Partners() {
  const ctx = await requireOffice();
  const [{ data }, h] = await Promise.all([loose(ctx.db).rpc("partner_list", { p_org: ctx.org.id }), headers()]);
  const list = (data ?? []) as Partner[];
  const portal = ctx.publicCode ? `https://${h.get("host") ?? ""}/partner/${ctx.publicCode}` : null;
  return (
    <div className="max-w-[1000px] space-y-4">
      <PageHeader title="Partners" sub="Agents and consultants who bring students. They sign in to their own portal; no payouts are made here." />
      {portal && <Section title="Partner portal address"><input readOnly aria-label="Partner portal" value={portal} className={`${inputCls} font-mono text-[12.5px]`} /></Section>}
      <Section flush>
        {list.length ? (
          <Table head={[{ label: "Partner" }, { label: "Students", right: true }, { label: "Applied", right: true }, { label: "Admitted", right: true }, { label: "Status" }]}>
            {list.map((p) => (
              <tr key={p.id}>
                <td className={td}><Link href={`/partners/${p.id}`} className={linkCls}>{p.firm ?? p.name}</Link><span className="block text-[12px] text-cx-muted">{p.name} · {p.email}</span></td>
                <td className={`${td} text-right tabular-nums`}>{p.students}</td><td className={`${td} text-right tabular-nums`}>{p.applied}</td><td className={`${td} text-right tabular-nums`}>{p.admitted}</td>
                <td className={td}>{p.status === "active" ? "Active" : "Paused"}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No partners yet.</Empty>}
      </Section>
      {ctx.isHead && <Section title="Add a partner"><ActionForm action={savePartner} className="space-y-3"><PartnerFields /><Submit className={btnPrimary} pending="Adding">Add</Submit></ActionForm></Section>}
    </div>
  );
}
