import { sectionLabel } from "@/lib/tds-label";
import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import type { TdsSection } from "@/lib/tax";
import { PageHeader, Section, Table, td, Empty, inputBase, inputCls, labelCls, btnGhost, btnPrimary, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { savePartyTax } from "@/app/(app)/tax-actions";

export const metadata = { title: "Suppliers' PAN" };

type PT = { party_id: number; pan: string | null; pan_status: string | null; gst_registration: string | null; tds_section: string | null; lower_cert_no: string | null; lower_rate: number | null; lower_from: string | null; lower_to: string | null; lower_limit: number | null; no_deduction_until: string | null };

export default async function Page({ searchParams }: { searchParams: Promise<{ party?: string }> }) {
  const { db, org, canWrite } = await requireBooks();
  const sp = await searchParams;
  const l = loose(db);
  const [{ data: parties }, { data: pts }, { data: sections }] = await Promise.all([
    db.from("party").select("id, name, kind").eq("org_id", org.id).eq("active", true).order("name"),
    l.from("party_tax").select("*").eq("org_id", org.id),
    l.rpc("tds_sections", { p_date: null }),
  ]);
  const map = new Map(((pts ?? []) as PT[]).map((p) => [p.party_id, p]));
  const sel = /^\d+$/.test(sp.party ?? "") ? Number(sp.party) : null;
  const cur = sel ? map.get(sel) : undefined;
  const selName = (parties ?? []).find((p) => p.id === sel)?.name;
  return (
    <div className="space-y-6">
      <PageHeader title="Suppliers' PAN" sub="Tax is deducted at a higher rate when a supplier has no valid PAN. Also keep any lower-deduction certificate or declaration here.">
        <form className="flex items-center gap-2">
          <select name="party" defaultValue={sel ? String(sel) : ""} aria-label="Person" className={`${inputBase} w-64`}><option value="">Choose a person</option>{(parties ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <button className={btnGhost}>Open</button>
        </form>
      </PageHeader>
      {sel && canWrite && (
        <Section title={selName ?? ""}>
          <ActionForm action={savePartyTax} className="grid gap-3 sm:grid-cols-3">
            <input type="hidden" name="party_id" value={sel} />
            <div><label htmlFor="pan" className={labelCls}>PAN</label><input id="pan" name="pan" defaultValue={cur?.pan ?? ""} maxLength={10} pattern="[A-Za-z]{5}[0-9]{4}[A-Za-z]" className={`${inputCls} uppercase`} /></div>
            <div><label htmlFor="pan_status" className={labelCls}>If no PAN</label><select id="pan_status" name="pan_status" defaultValue={cur?.pan_status ?? ""} className={inputCls}><option value="">Not stated</option><option value="applied">Applied for</option><option value="invalid">Not valid</option><option value="not_available">Not available</option></select></div>
            <div><label htmlFor="gst_registration" className={labelCls}>GST status</label><select id="gst_registration" name="gst_registration" defaultValue={cur?.gst_registration ?? ""} className={inputCls}><option value="">Not stated</option><option value="registered">Registered</option><option value="unregistered">Not registered</option><option value="composition">Composition</option><option value="sez">SEZ</option><option value="overseas">Overseas</option></select></div>
            <div><label htmlFor="tds_section" className={labelCls}>Usual nature of payment</label><select id="tds_section" name="tds_section" defaultValue={cur?.tds_section ?? ""} className={inputCls}><option value="">None</option>{((sections ?? []) as TdsSection[]).map((s) => <option key={s.section_code} value={s.section_code}>{sectionLabel(s)}</option>)}</select></div>
            <div><label htmlFor="no_deduction_until" className={labelCls}>No-deduction declaration valid to</label><input id="no_deduction_until" name="no_deduction_until" type="date" defaultValue={cur?.no_deduction_until ?? ""} className={inputCls} /></div>
            <div />
            <div><label htmlFor="lower_cert_no" className={labelCls}>Lower-deduction certificate number</label><input id="lower_cert_no" name="lower_cert_no" defaultValue={cur?.lower_cert_no ?? ""} maxLength={15} className={inputCls} /></div>
            <div><label htmlFor="lower_rate" className={labelCls}>Rate on the certificate (%)</label><input id="lower_rate" name="lower_rate" inputMode="decimal" defaultValue={cur?.lower_rate ?? ""} className={inputCls} /></div>
            <div><label htmlFor="lower_limit" className={labelCls}>Limit on the certificate (₹)</label><input id="lower_limit" name="lower_limit" inputMode="decimal" defaultValue={cur?.lower_limit ?? ""} className={inputCls} /></div>
            <div><label htmlFor="lower_from" className={labelCls}>Valid from</label><input id="lower_from" name="lower_from" type="date" defaultValue={cur?.lower_from ?? ""} className={inputCls} /></div>
            <div><label htmlFor="lower_to" className={labelCls}>Valid to</label><input id="lower_to" name="lower_to" type="date" defaultValue={cur?.lower_to ?? ""} className={inputCls} /></div>
            <div className="flex items-end"><Submit className={btnPrimary}>Save</Submit></div>
          </ActionForm>
        </Section>
      )}
      <Section flush>
        {(parties ?? []).length ? (
          <Table head={[{ label: "Name" }, { label: "PAN" }, { label: "Certificate or declaration" }]}>
            {(parties ?? []).map((p) => { const t = map.get(p.id); return (
              <tr key={p.id}><td className={td}><a className="font-medium text-cx-link hover:underline" href={`/tds/party?party=${p.id}`}>{p.name}</a></td><td className={td}>{t?.pan ?? (p.kind === "customer" ? "" : <Status tone="warn">Missing</Status>)}</td>
                <td className={td}>{t?.lower_cert_no ? `Lower deduction ${t.lower_cert_no}` : t?.no_deduction_until ? `No deduction to ${t.no_deduction_until}` : ""}</td></tr>
            ); })}
          </Table>
        ) : <Empty>No customers or suppliers yet.</Empty>}
      </Section>
    </div>
  );
}
