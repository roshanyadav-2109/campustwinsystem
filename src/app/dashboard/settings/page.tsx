import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { GoLiveCard, goLiveSteps, type GoLive } from "@/components/settings/golive-card";
import { settingsSections } from "./sections";

// Settings home. While a new institution is still setting up, it shows "Get ready to go live" (0800, one read);
// once every step is done, or someone hides the card, Settings opens on its first section as before.
export default async function SettingsIndex() {
  const session = await getSession();
  const first = session ? settingsSections(session)[0] : undefined;
  if (session) {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("golive_checklist" as never);
    const g = (error ? null : data) as GoLive | null;
    if (g && !g.dismissed && goLiveSteps(g).some((s) => !s.done)) {
      return (
        <div>
          <PageHeader title="Settings" description="Finish these steps before staff, students and parents start using CampusTwin. Each step ticks itself when the data is in." />
          <GoLiveCard data={g} session={session} />
          <p className="mt-3 text-[13px] text-ink-500">Every other setting is in the Settings list.</p>
        </div>
      );
    }
  }
  redirect(first?.href ?? "/dashboard");
}
