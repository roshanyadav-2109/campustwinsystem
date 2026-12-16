import { requirePerm } from "@/lib/support";
import { OnboardingList } from "@/components/console/onboarding-list";

export const metadata = { title: "Onboarding" };

export default async function OnboardingPage() {
  const u = await requirePerm("onboard.view");
  return <OnboardingList u={u} done={false} />;
}
