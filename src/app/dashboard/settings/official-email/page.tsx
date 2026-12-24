import { guardTab } from "@/lib/access";
import { SettingsHead } from "@/components/settings/kit";
import { None } from "@/components/student/record-list";
import { getOfficialDomains } from "./actions";
import { Domains } from "./domains-form";

// Settings > Official email domains (0988): one list for the whole institution account, used by every Eternity product.
// Office staff, wardens, owners and the IT coordinator must use an address on it. The main admin and the IT coordinator change it.
export default async function OfficialEmailPage() {
  const denied = await guardTab("/dashboard/settings/official-email");
  if (denied) return denied;
  const v = await getOfficialDomains();
  return (
    <div>
      <SettingsHead title="Official email domains" />
      {v ? <Domains domains={v.domains} canEdit={v.can_edit} /> : <None>Official email domains are not available here.</None>}
    </div>
  );
}
