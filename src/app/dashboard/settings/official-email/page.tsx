import { guardTab } from "@/lib/access";
import { PageHeader } from "@/components/ui/page-header";
import { getOfficialDomains } from "./actions";
import { DomainsForm } from "./domains-form";

// Settings > Official email domains (0988): one list for the whole institution account, used by every Eternity product.
// Office staff, wardens, owners and the IT coordinator must use an address on it. The main admin and the IT coordinator change it.
export default async function OfficialEmailPage() {
  const denied = await guardTab("/dashboard/settings/official-email");
  if (denied) return denied;
  const v = await getOfficialDomains();
  return (
    <div className="space-y-5">
      <PageHeader title="Official email domains" description="Office work needs the institution's own email (office@college.edu, accounts@college.edu, warden.boyshostel@college.edu), never a personal email." />
      {!v ? <p className="text-[14px] text-ink-500">Official email domains are not available here.</p>
        : v.can_edit ? <DomainsForm domains={v.domains} />
        : <p className="text-[14px] text-ink-700">{v.domains.join(", ") || "None added yet."} Only the main admin or the IT coordinator can change this.</p>}
      {v && v.domains.length === 0 && <p className="text-[13px] text-ink-500">Until a domain is added, no new office role can be given in any Eternity product.</p>}
    </div>
  );
}
