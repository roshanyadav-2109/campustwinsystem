import Link from "next/link";
import { requireAdmin } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, inputCls, labelCls, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveSettings } from "../../actions";
import { saveBranding } from "./actions";

export const metadata = { title: "Settings" };

export default async function Settings() {
  const { db, org } = await requireAdmin();
  const { data: s } = await loose(db).from("settings").select("*").eq("org_id", org.id).single();

  return (
    <div>
      <PageHeader title="Settings" sub={org.name} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Section title="Institution and tax details">
          <ActionForm action={saveSettings} className="space-y-4">
            <div><label htmlFor="display_name" className={labelCls}>Name shown to alumni and on receipts</label><input id="display_name" name="display_name" maxLength={200} defaultValue={s?.display_name ?? ""} className={inputCls} /></div>
            <div><label htmlFor="address" className={labelCls}>Address (on receipts)</label><textarea id="address" name="address" rows={2} maxLength={500} defaultValue={s?.address ?? ""} className={inputCls} /></div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div><label htmlFor="pan" className={labelCls}>Institution&apos;s PAN</label><input id="pan" name="pan" maxLength={10} defaultValue={s?.pan ?? ""} className={`${inputCls} uppercase`} /></div>
              <div><label htmlFor="reg_80g" className={labelCls}>80G registration number</label><input id="reg_80g" name="reg_80g" maxLength={60} defaultValue={s?.reg_80g ?? ""} className={inputCls} /></div>
            </div>
            <div><label htmlFor="reg_80g_valid_until" className={labelCls}>80G registration valid until</label><input id="reg_80g_valid_until" name="reg_80g_valid_until" type="date" defaultValue={s?.reg_80g_valid_until ?? ""} className={inputCls} /></div>
            <label className="flex items-start gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="fcra_registered" defaultChecked={s?.fcra_registered} className="mt-0.5 h-4 w-4 accent-cx-text" /> Registered under FCRA (allowed to receive donations from foreign citizens)</label>
            <label className="flex items-start gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="join_open" defaultChecked={s?.join_open} className="mt-0.5 h-4 w-4 accent-cx-text" /> Accept requests to join through the join link</label>
            <Submit className={btnPrimary}>Save</Submit>
          </ActionForm>
        </Section>
        <div className="space-y-4">
          <Section title="Name and colour" desc="Shown at the top of every page for everyone in your network.">
            <ActionForm action={saveBranding} className="space-y-3">
              <div><label htmlFor="brand_name" className={labelCls}>Name to show</label><input id="brand_name" name="brand_name" required maxLength={120} defaultValue={s?.brand_name ?? s?.display_name ?? org.name} className={inputCls} /></div>
              <div><label htmlFor="colour" className={labelCls}>Colour</label><input required id="colour" name="colour" type="color" defaultValue={s?.colour ?? "#1f2937"} className="h-9 w-16 cursor-pointer rounded-md border border-cx-line bg-cx-card p-1" /></div>
              <Submit className={btnGhost} pending="Saving">Save</Submit>
            </ActionForm>
          </Section>
          <Section title="Join link" desc="Alumni who ask to join through this link wait for the alumni office to verify them.">
            <p className="break-all text-[13.5px] text-cx-text">/join/{s?.join_code}</p>
            <p className="mt-1 text-[12.5px] text-cx-muted">{s?.join_open ? "Requests are open." : "Requests are closed."} Change this on the left.</p>
          </Section>
          <Section title="People and billing">
            <ul className="space-y-1.5 text-[13.5px]">
              <li><Link href="/settings/team" className={linkCls}>Team and roles</Link> <span className="text-cx-muted">who works in the alumni office, chapter and batch admins, finance</span></li>
              <li><Link href="/settings/billing" className={linkCls}>Billing</Link> <span className="text-cx-muted">plan, invoices, trial</span></li>
              <li><Link href="/settings/access-log" className={linkCls}>Access log</Link> <span className="text-cx-muted">who saw contact details, PAN or proofs</span></li>
              <li><Link href="/settings/audit" className={linkCls}>Audit trail</Link> <span className="text-cx-muted">every change, with who and when</span></li>
              <li><Link href="/devices" className={linkCls}>My devices</Link></li>
            </ul>
          </Section>
        </div>
      </div>
    </div>
  );
}
