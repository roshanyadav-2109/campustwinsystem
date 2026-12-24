import { getItContext } from "@/lib/it";
import { Tabs } from "@/ui/parts";
import { SettingsHead } from "@/components/settings/kit";

type At = "" | "/check" | "/tickets" | "/gateways";
/** The parts of IT. The gateways are for the IT coordinator only. */
export async function ItTabs({ at }: { at: At }) {
  const ctx = await getItContext();
  const parts = [["", "Problems"], ["/check", "Why can't they see it"], ["/tickets", "Tickets to Eternity"], ...(ctx?.it ? [["/gateways", "Payment gateways"]] : [])];
  return <Tabs label="IT" items={parts.map(([p, label]) => ({ href: `/dashboard/it${p}`, label, active: p === at }))} />;
}
/** The title of an IT page with its main step, and the parts of IT under it. */
export function ItHead({ at, actions }: { at: At; actions?: React.ReactNode }) {
  return <><SettingsHead title="IT" actions={actions} /><ItTabs at={at} /></>;
}
