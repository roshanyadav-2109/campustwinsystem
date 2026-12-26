import { requireSettingsShell } from "@/lib/context";
import { SETTINGS_TITLES } from "@/lib/nav";
import { SettingsTitle } from "@/components/settings-title";

// Every Settings page: its title (the same words as on the Settings page) and the way back. Each page guards itself.
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  await requireSettingsShell();
  return <div><SettingsTitle titles={SETTINGS_TITLES} />{children}</div>;
}
