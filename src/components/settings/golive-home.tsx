import { cache } from "react";
import Link from "@/components/ui/hover-link";
import { createClient } from "@/lib/supabase/server";
import { canSetUp } from "@/lib/roles";
import type { Session } from "@/lib/session";
import { Bar, Icon } from "@/ui/kit";
import { GoLiveCard, goLiveSteps, type GoLive } from "./golive-card";

// The go-live checklist on the dashboard (1005). The main admin and the IT coordinator get the whole checklist first, as their
// home, while steps are left and nobody has hidden it; the office (the other people who set up) gets one line with the progress
// and a link. Nothing for anyone else, and nothing once it is done or hidden (one database read, only for those who set up).
const readGoLive = cache(async () => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("golive_checklist" as never);
  return (error ? null : data) as GoLive | null;
});
export async function GoLiveHome({ session }: { session: Session }) {
  if (!canSetUp(session)) return null;
  const g = await readGoLive();
  if (!g || g.dismissed) return null;
  const steps = goLiveSteps(g);
  const left = steps.filter((s) => !s.done).length;
  if (!left) return null;
  if (session.mainAdmin || session.erpCoordinator) {
    return <GoLiveCard data={g} session={session} title={`Set up ${session.school.shortName ?? session.school.name}`} />;
  }
  return (
    <Link href="/dashboard/settings" className="mb-6 flex w-fit max-w-full max-lg:w-full max-lg:mb-3 items-center gap-3 rounded-[8px] bg-panel px-[18px] py-3 text-[14px] text-ink-900 hover:bg-[var(--k-sec2)]">
      <b className="font-semibold max-lg:mr-auto">Still to set up</b>
      <Bar pct={((steps.length - left) / steps.length) * 100} label="Set up so far" width={100} />
      <span className="tabular">{steps.length - left}/{steps.length} done</span>
      <Icon name="caret-right" size={12} />
    </Link>
  );
}
