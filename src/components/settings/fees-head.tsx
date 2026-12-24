import { Tabs } from "@/ui/parts";
import { SettingsHead } from "./kit";

const BASE = "/dashboard/settings/fees";
const PARTS = [{ href: BASE, label: "Amounts" }, { href: `${BASE}/instalments`, label: "Instalments" }, { href: `${BASE}/concessions`, label: "Concessions" }, { href: `${BASE}/late-fee`, label: "Late fee" }];

/** The title and the four parts of the fee settings; each part is its own address. at: "" is the first. */
export function FeesHead({ at, actions }: { at: "" | "/instalments" | "/concessions" | "/late-fee"; actions?: React.ReactNode }) {
  return <><SettingsHead title="Fees" actions={actions} /><Tabs label="Fee settings" items={PARTS.map((p) => ({ ...p, active: p.href === BASE + at }))} /></>;
}
