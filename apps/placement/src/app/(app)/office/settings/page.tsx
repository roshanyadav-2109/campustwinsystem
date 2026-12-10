import { requireConfig } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { Tabs } from "@/components/tabs";
import { saveInstitution, saveLogo } from "./actions";

export const metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

// The institution: name, kind, campuses and departments (the words every package uses for scopes, imports and filters),
// contact details and brand. Other packages' settings (student rules, policy, recruiter fields) live on their own pages.
export default async function Settings() {
  const { db, org } = await requireConfig();
  const { data: s } = await loose(db).from("settings").select("display_name, brand_name, colour, org_kind, campuses, departments, contact_email, phone, address, website, logo_data").eq("org_id", org.id).maybeSingle();
  return (
    <div>
      <PageHeader title="Settings" sub={org.name} />
      <Tabs items={[
        { href: "/office/settings", label: "Institution" },
        { href: "/settings/team", label: "Team and roles" },
        { href: "/settings/billing", label: "Billing" },
        { href: "/settings/access-log", label: "Access log" },
        { href: "/settings/audit", label: "Audit trail" },
      ]} />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Section title="Institution">
          <ActionForm action={saveInstitution} className="space-y-4">
            <div><label htmlFor="display_name" className={labelCls}>Name shown to students and recruiters</label><input id="display_name" name="display_name" maxLength={160} defaultValue={s?.display_name ?? ""} className={inputCls} /></div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div><label htmlFor="org_kind" className={labelCls}>Type</label>
                <select id="org_kind" name="org_kind" defaultValue={s?.org_kind ?? "college"} className={inputCls}><option value="college">College</option><option value="university">University</option></select></div>
              <div><label htmlFor="brand_name" className={labelCls}>Short name (top bar)</label><input id="brand_name" name="brand_name" maxLength={120} defaultValue={s?.brand_name ?? ""} className={inputCls} /></div>
            </div>
            <div><label htmlFor="campuses" className={labelCls}>Campuses (one per line)</label>
              <textarea id="campuses" name="campuses" rows={3} defaultValue={(s?.campuses ?? []).join("\n")} className={inputCls} />
              <p className="mt-1 text-[12px] text-cx-faint">Leave empty for a single campus. Coordinators can be limited to some campuses.</p></div>
            <div><label htmlFor="departments" className={labelCls}>Departments (one per line)</label>
              <textarea id="departments" name="departments" rows={5} defaultValue={(s?.departments ?? []).join("\n")} className={inputCls} />
              <p className="mt-1 text-[12px] text-cx-faint">Faculty coordinators are given one or more of these. Use the same words as in your student import.</p></div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div><label htmlFor="contact_email" className={labelCls}>Placement cell email</label><input id="contact_email" name="contact_email" type="email" maxLength={200} defaultValue={s?.contact_email ?? ""} className={inputCls} /></div>
              <div><label htmlFor="phone" className={labelCls}>Phone</label><input id="phone" name="phone" maxLength={20} defaultValue={s?.phone ?? ""} className={inputCls} /></div>
            </div>
            <div><label htmlFor="address" className={labelCls}>Address</label><textarea id="address" name="address" rows={2} maxLength={400} defaultValue={s?.address ?? ""} className={inputCls} /></div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div><label htmlFor="website" className={labelCls}>Website</label><input id="website" name="website" maxLength={200} placeholder="https://" defaultValue={s?.website ?? ""} className={inputCls} /></div>
              <div><label htmlFor="colour" className={labelCls}>Colour</label><input id="colour" name="colour" type="color" defaultValue={s?.colour ?? "#1f2937"} className="h-8 w-16 rounded-md border border-cx-line-strong" /></div>
            </div>
            <Submit className={btnPrimary}>Save</Submit>
          </ActionForm>
        </Section>
        <Section title="Logo" desc="PNG, JPEG or WebP, under 200 KB. Shown on the sign-in pages of your students and recruiters.">
          {s?.logo_data && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={s.logo_data} alt="Current logo" className="mb-3 max-h-16 rounded border border-cx-line bg-white p-1" />
          )}
          <ActionForm action={saveLogo} className="space-y-3">
            <div><label htmlFor="logo" className={labelCls}>Logo file (PNG, JPEG or WebP, up to 200 KB)</label><input id="logo" name="logo" type="file" required accept="image/png,image/jpeg,image/webp" className="block w-full text-[13px]" /></div>
            <div className="flex gap-2">
              <Submit className={btnGhost} pending="Uploading">Upload</Submit>
              {s?.logo_data && <button name="remove" value="1" formNoValidate className={btnGhost}>Remove</button>}
            </div>
          </ActionForm>
        </Section>
      </div>
    </div>
  );
}
