/* eslint-disable @typescript-eslint/no-explicit-any */
import { Section, inputCls, labelCls, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { setOfficialDomains } from "@/app/(app)/it/official-domains-actions";

// Official email domains (0988): one list for the whole institution account, used by every product. Office work (every office or work role,
// owners and admins, the IT coordinator, wardens) needs an address on one of these domains; public mail domains cannot be added.
// The main admin and the IT coordinator change it; the database decides who sees and changes it.
export async function OfficialDomains({ db, orgId }: { db: any; orgId: string | null }) {
  if (!orgId) return null;
  const { data, error } = await db.schema("public").rpc("official_domains", { p_org: orgId });
  const d = (error ? null : data) as { can_edit?: boolean; domains?: string[] } | null;
  if (!d) return null;
  const list = d.domains ?? [];
  return (
    <Section title="Official email domains" desc="Your own mail domains, for example college.edu. Office staff, wardens, owners and the IT coordinator must sign in with an address on one of them (office@college.edu, accounts@college.edu), never a personal email. Shared by every Eternity product. Gmail, Yahoo, Outlook and other public domains cannot be added.">
      {d.can_edit ? (
        <ActionForm action={setOfficialDomains} className="space-y-2">
          <div><label htmlFor="official-domains" className={labelCls}>Domains, one on each line <span className="text-red-600">*</span></label>
            <textarea id="official-domains" name="domains" rows={4} defaultValue={list.join("\n")} className={inputCls} placeholder="college.edu" /></div>
          <Submit className={btnGhost} pending="Saving">Save</Submit>
        </ActionForm>
      ) : <p className="text-[13.5px] text-cx-text-2">{list.join(", ") || "None added yet."} Only the main admin or the IT coordinator can change this.</p>}
      {list.length === 0 && <p className="mt-2 text-[12.5px] text-cx-muted">Until a domain is added, no new office role can be given in any product.</p>}
    </Section>
  );
}

// Shown to a login that holds an office role on a personal or foreign address. Existing roles are not removed; the IT Issues page lists them.
export async function OfficialEmailBanner({ db, orgId }: { db: any; orgId: string | null }) {
  if (!orgId) return null;
  const [{ data, error }, ro] = await Promise.all([
    db.schema("public").rpc("office_email_check", { p_org: orgId }),
    // restricted for an unpaid or bounced payment (1024): read-only, enforced in the database; this only says so
    db.schema("public").rpc("read_only_org", { p_org: orgId }),
  ]);
  const d = (error ? null : data) as { warn?: boolean; message?: string; email?: string } | null;
  const readOnly = !ro?.error && (ro?.data as { read_only?: boolean } | null)?.read_only === true;
  if (!d?.warn && !readOnly) return null;
  return (
    <>
      {readOnly && (
        <div role="alert" className="mb-3 rounded-md border border-red-300 bg-red-50 px-4 py-2.5 text-[13.5px] text-red-900">
          <span className="font-medium">Read-only mode.</span> This institution&apos;s account is read-only until a payment to CampusTwin is settled. You can see everything, but no changes can be saved. Nothing has been deleted.
        </div>
      )}
      {d?.warn && (
        <div role="alert" className="mb-3 rounded-md border border-amber-300 bg-amber-50 px-4 py-2.5 text-[13.5px] text-amber-900">
          <span className="font-medium">Use your institution&apos;s email for office work.</span> {d.message}
        </div>
      )}
    </>
  );
}
