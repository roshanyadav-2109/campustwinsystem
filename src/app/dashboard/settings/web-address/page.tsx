import { guardTab } from "@/lib/access";
import { SettingsHead } from "@/components/settings/kit";
import { None } from "@/components/student/record-list";
import { CNAME_TARGET } from "@/core/custom-hosts";
import { getWebAddress } from "./actions";
import { WebAddressCard } from "./web-address-card";

// Settings > Web address (0901): CampusTwin on the institution's own address (erp.youruni.ac.in). The main admin adds it,
// IT adds one CNAME, Cloudflare issues the certificate, and the main admin chooses which address people use.
export default async function WebAddressPage() {
  const denied = await guardTab("/dashboard/settings/web-address");
  if (denied) return denied;
  const v = await getWebAddress();
  return (
    <div>
      <SettingsHead title="Web address" />
      {v ? <WebAddressCard view={v} target={CNAME_TARGET} /> : <None>You can&apos;t change the web address here</None>}
    </div>
  );
}
