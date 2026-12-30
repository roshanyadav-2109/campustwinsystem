import { feeCtx, feeEdition } from "@/lib/fees";
import { areaFor } from "@/lib/nav";
import { isCashierOnly } from "@/lib/roles";
import { FeeTabs } from "@/components/area-nav";

// The fee layout tells the frame which tabs Fees has, because fee letters and clearance are for colleges and universities only.
// The cashier has every counter page in the menu, so no tabs; before fees are set up there is nothing to open.
export default async function FeesLayout({ children }: { children: React.ReactNode }) {
  const ctx = await feeCtx("read");
  const tabs = ctx.fs && !isCashierOnly(ctx) ? areaFor(ctx, "fees", ctx.caps.all ? await feeEdition(ctx.org.id) : null) : null;
  return <div><FeeTabs tabs={tabs?.tabs ?? null} />{children}</div>;
}
