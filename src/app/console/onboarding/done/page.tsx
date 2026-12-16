import { requirePerm } from "@/lib/support";
import { OnboardingList } from "@/components/console/onboarding-list";

export const metadata = { title: "Onboarding done" };

export default async function OnboardingDonePage() {
  const u = await requirePerm("onboard.view");
  return <OnboardingList u={u} done />;
}
