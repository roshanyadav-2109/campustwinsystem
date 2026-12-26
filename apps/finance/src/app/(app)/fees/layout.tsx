import { feeCtx, feeEdition } from "@/lib/fees";
import { areaFor } from "@/lib/nav";
import { isCashierOnly } from "@/lib/roles";
import { AreaTabs } from "@/components/area-nav";

// The tabs of Fees stand here, not in the frame, because fee letters and clearance are for colleges and universities only.
// The cashier has every counter page in the menu, so no tabs; before fees are set up there is nothing to open.
export default async function FeesLayout({ children }: { children: React.ReactNode }) {
  const ctx = await feeCtx("read");
  const tabs = ctx.fs && !isCashierOnly(ctx) ? areaFor(ctx, "fees", ctx.caps.all ? await feeEdition(ctx.org.id) : null) : null;
  return <div>{tabs && <AreaTabs areas={[tabs]} />}{children}</div>;
}
