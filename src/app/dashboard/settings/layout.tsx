import { getSession } from "@/lib/session";
import { guardTab } from "@/lib/access";
import { SettingsFrame } from "@/components/settings/kit";
import { visibleSettingsSections } from "./sections";

// Settings: everything an institution sets up once. The home (page.tsx) lists the sections by name; a section uses the whole page
// and its round arrow leads back. Each section page also guards itself, so a shared link cannot open one this person does not have.
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const denied = await guardTab("/dashboard/settings");
  if (denied) return denied;
  const sections = await visibleSettingsSections((await getSession())!);
  return <SettingsFrame on={sections.length > 1}>{children}</SettingsFrame>;
}
