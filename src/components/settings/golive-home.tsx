import Link from "@/components/ui/hover-link";
import { createClient } from "@/lib/supabase/server";
import { canSetUp } from "@/lib/roles";
import type { Session } from "@/lib/session";
import { GoLiveCard, goLiveSteps, type GoLive } from "./golive-card";

// The go-live checklist on the dashboard (1005). The main admin and the IT coordinator get the whole checklist first, as their
// home, while steps are left and nobody has hidden it; the office (the other people who set up) gets one line with the progress
// and a link. Nothing for anyone else, and nothing once it is done or hidden (one database read, only for those who set up).
export async function GoLiveHome({ session }: { session: Session }) {
  if (!canSetUp(session)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("golive_checklist" as never);
  const g = (error ? null : data) as GoLive | null;
  if (!g || g.dismissed) return null;
  const steps = goLiveSteps(g);
  const left = steps.filter((s) => !s.done).length;
  if (!left) return null;
  if (session.mainAdmin || session.erpCoordinator) {
    return (
      <section className="mb-6" aria-label="Get ready to go live">
        <h2 className="mb-1 text-[18px] font-semibold text-ink-900">Set up {session.school.shortName ?? session.school.name}</h2>
        <p className="mb-3 text-[13px] text-ink-700">Finish these before staff and students start. Steps tick themselves as you go.</p>
        <GoLiveCard data={g} session={session} />
      </section>
    );
  }
  return (
    <p className="mb-4 rounded-sm border border-hair bg-white px-4 py-2.5 text-[13px] text-ink-700">
      Get ready to go live: {steps.length - left} of {steps.length} steps done.{" "}
      <Link href="/dashboard/settings" className="font-medium text-[#2a5ee0] hover:underline">Open the checklist</Link>
    </p>
  );
}
