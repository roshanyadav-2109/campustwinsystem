import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Table, td, tdHide, Empty, Status, Meter, inputCls, btnPrimary } from "@/components/ui";
import { Student } from "@/components/people";
import { Panel } from "@/components/panel";
import { ActionForm, Submit } from "@/components/action-form";
import { headers } from "next/headers";
import { savePartner } from "./actions";
import { PartnerFields, type Partner } from "./fields";
import { onPhone } from "@/phone/on-phone";
import { PhonePartners } from "@/phone/partners/partners";

export const metadata = { title: "Partners" };
export const dynamic = "force-dynamic";

// Agents and education consultants (1058): they add students in their own portal and see only their own students and commission.
export default async function Partners() {
  const ctx = await requireOffice();
  const [{ data }, h] = await Promise.all([loose(ctx.db).rpc("partner_list", { p_org: ctx.org.id }), headers()]);
  const list = (data ?? []) as Partner[];
  const portal = ctx.publicCode ? `https://${h.get("host") ?? ""}/partner/${ctx.publicCode}` : null;
  const phone = await onPhone();
  return (
    <div className="space-y-4">
      <PageHeader title="Partners">
        {ctx.isHead && (
          <Panel button="Add partner" title="Add partner" className={btnPrimary}>
            <ActionForm action={savePartner} className="space-y-4"><PartnerFields /><Submit className={btnPrimary} pending="Adding">Add partner</Submit></ActionForm>
          </Panel>
        )}
      </PageHeader>
      {phone && list.length ? <PhonePartners rows={list} /> : <Section className="pt-4" flush>
        {list.length ? (
          <Table head={[{ label: "Partner" }, { label: "Students", right: true }, { label: "Applied", right: true, hide: true }, { label: "Admitted", width: "26%" }, { label: "Status", hide: true }]}>
            {list.map((p) => (
              <tr key={p.id}>
                <td className={`${td} max-w-[170px] md:max-w-[340px]`}><Student href={`/partners/${p.id}`} name={p.firm ?? p.name} small={p.firm ? p.name : p.email} />{p.status !== "active" && <span className="mt-1 block md:hidden"><Status tone="off">Paused</Status></span>}</td>
                <td className={`${td} text-right font-semibold tabular-nums`}>{p.students}</td>
                <td className={`${tdHide} text-right font-semibold tabular-nums`}>{p.applied}</td>
                <td className={td}><Meter value={p.admitted} of={p.students} label={`${p.admitted} of ${p.students} students admitted`} /></td>
                <td className={tdHide}><Status tone={p.status === "active" ? "ok" : "off"}>{p.status === "active" ? "Active" : "Paused"}</Status></td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No partners yet</Empty>}
      </Section>}
      {portal && (
        <Section title="Partner sign-in page" className="max-w-[640px]">
          <input readOnly aria-label="Partner sign-in page" value={portal} className={`${inputCls} text-[12.5px]`} />
        </Section>
      )}
    </div>
  );
}
