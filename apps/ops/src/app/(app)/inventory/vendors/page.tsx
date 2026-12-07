/* eslint-disable @typescript-eslint/no-explicit-any */
import { purCtx, PUR_TABS } from "@/lib/purchase/data";
import { SectionTabs } from "@/lib/library/ui";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, Status } from "@/components/ui";
import { CallForm } from "@/lib/purchase/forms";

export const metadata = { title: "Vendors" };

const TONE: Record<string, "ok" | "warn" | "bad" | "off"> = { active: "ok", inactive: "off", blacklisted: "bad" };
const WORD: Record<string, string> = { active: "Active", inactive: "Not in use", blacklisted: "Blacklisted" };

function VendorFields({ v }: { v?: any }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <div><label className={labelCls}>Name</label><input name="o_name" required defaultValue={v?.name ?? ""} maxLength={120} className={inputCls} /></div>
      <div><label className={labelCls}>GSTIN</label><input name="o_gstin" defaultValue={v?.gstin ?? ""} maxLength={15} className={inputCls} /></div>
      <div><label className={labelCls}>PAN</label><input name="o_pan" defaultValue={v?.pan ?? ""} maxLength={10} className={inputCls} /></div>
      <div><label className={labelCls}>Contact person</label><input name="o_contact_name" defaultValue={v?.contact_name ?? ""} maxLength={80} className={inputCls} /></div>
      <div><label className={labelCls}>Phone</label><input name="o_phone" defaultValue={v?.phone ?? ""} maxLength={30} className={inputCls} /></div>
      <div><label className={labelCls}>Email</label><input name="o_email" defaultValue={v?.email ?? ""} maxLength={120} className={inputCls} /></div>
      <div className="sm:col-span-2"><label className={labelCls}>Address</label><input name="o_address" defaultValue={v?.address ?? ""} maxLength={300} className={inputCls} /></div>
      <div><label className={labelCls}>Categories (comma separated)</label><input name="oa_categories" defaultValue={(v?.categories ?? []).join(", ")} className={inputCls} /></div>
    </div>
  );
}

export default async function Vendors() {
  const { ldb, access, canWrite } = await purCtx();
  if (!access.reader) return (<><PageHeader title="Vendors" /><Section><Empty>Vendors are for the store desk, the principal, finance and Management.</Empty></Section></>);
  const { data } = await ldb.schema("ops").from("pur_vendor").select("*").order("name").limit(2000);
  const rows = (data ?? []) as any[];
  const edit = access.desk && canWrite;
  return (
    <>
      <PageHeader title="Vendors" sub="Suppliers with their GSTIN and PAN. A blacklisted vendor cannot quote or be ordered from." />
      <SectionTabs items={PUR_TABS} at="/inventory/vendors" qs="" />
      <div className="grid gap-4">
        <Section flush>
          {!rows.length ? <Empty>No vendors yet.</Empty> : (
            <Table head={[{ label: "Vendor" }, { label: "GSTIN and PAN" }, { label: "Contact" }, { label: "Standing" }, { label: "" }]}>
              {rows.map((v) => (
                <tr key={v.id}>
                  <td className={td}><span className="font-medium text-cx-text">{v.name}</span>{v.categories?.length ? <span className="block text-[12px] text-cx-muted">{v.categories.join(", ")}</span> : null}</td>
                  <td className={td}>{v.gstin ?? "-"}<span className="block text-[12px] text-cx-muted">{v.pan ?? ""}</span></td>
                  <td className={td}>{v.contact_name ?? ""}<span className="block text-[12px] text-cx-muted">{[v.phone, v.email].filter(Boolean).join(", ")}</span></td>
                  <td className={td}><Status tone={TONE[v.status] ?? "off"}>{WORD[v.status] ?? v.status}</Status>{v.status_reason ? <span className="block text-[12px] text-cx-muted">{v.status_reason}</span> : null}</td>
                  <td className={`${td} text-right`}>
                    {edit && (
                      <details className="text-left"><summary className="cursor-pointer text-[13px] font-medium text-cx-link">Change</summary>
                        <div className="mt-3 grid min-w-[340px] gap-3">
                          <CallForm fn="pur_vendor_save" fields={{ o_id: v.id }} ok="Vendor saved." submit="Save" className="grid gap-3"><VendorFields v={v} /></CallForm>
                          <CallForm fn="pur_vendor_status" fields={{ a_p_id: v.id }} ok="Saved." submit="Set" className="flex flex-wrap items-end gap-2">
                            <select name="a_p_status" defaultValue={v.status} aria-label="Standing" className={`${inputCls} !w-40`}><option value="active">Active</option><option value="inactive">Not in use</option><option value="blacklisted">Blacklisted</option></select>
                            <input name="a_p_reason" placeholder="Why (needed to blacklist)" maxLength={300} aria-label="Reason" className={`${inputCls} !w-56`} />
                          </CallForm>
                        </div>
                      </details>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Section>
        {edit && (
          <Section title="Add a vendor">
            <CallForm fn="pur_vendor_save" ok="Vendor added." submit="Add the vendor" kind="primary" className="grid gap-3"><VendorFields /></CallForm>
          </Section>
        )}
      </div>
    </>
  );
}
