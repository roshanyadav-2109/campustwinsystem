import { guardTab } from "@/lib/access";
import { PageHeader } from "@/components/ui/page-header";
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
    <div className="space-y-5">
      <PageHeader title="Web address" description="Open CampusTwin on your own address." />
      {v ? <WebAddressCard view={v} target={CNAME_TARGET} /> : <p className="text-[14px] text-ink-500">The web address is not available here.</p>}
    </div>
  );
}
