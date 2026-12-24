import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { getT } from "@/i18n/server";
import { createClient } from "@/lib/supabase/server";
import { SettingsHead } from "@/components/settings/kit";
import { SettingsIndex } from "@/components/settings/settings-nav";
import { GoLiveCard, goLiveSteps, type GoLive } from "@/components/settings/golive-card";
import { GoLiveDismiss } from "@/components/settings/golive-dismiss";
import { GROUP_ORDER, settingsGroup, settingsHelp, visibleSettingsSections } from "./sections";

// Settings home: what still needs setting up first (0800, one read; gone once every step is done or someone hides it), then every
// section by name under plain groups. Someone with a single section goes straight to it.
export default async function SettingsHome() {
  const session = await getSession();
  if (!session) redirect("/dashboard");
  const sections = await visibleSettingsSections(session);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("golive_checklist" as never);
  const g = (error ? null : data) as GoLive | null;
  const left = !!g && goLiveSteps(g).some((s) => !s.done);
  const listed = !!g && left && !g.dismissed;
  if (!listed && sections.length < 2) redirect(sections[0]?.href ?? "/dashboard");
  const { t } = await getT(session.school.edition);
  const items = sections.map((r) => ({ href: r.href, label: t(r.labelKey), group: settingsGroup(r.href), help: settingsHelp(r.href) }))
    .sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group));
  return (
    <div>
      <SettingsHead title={t("settings.title")} back={null} actions={left && g?.dismissed ? <GoLiveDismiss show /> : undefined} />
      {listed && <GoLiveCard data={g} session={session} />}
      <SettingsIndex items={items} />
    </div>
  );
}
