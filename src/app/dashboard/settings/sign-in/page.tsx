import { guardTab } from "@/lib/access";
import { PageHeader } from "@/components/ui/page-header";
import { getSignInSettings } from "./actions";
import { SignInSettingsCard } from "./sign-in-settings";

// Settings → Sign-in: which accounts people sign in with (Google, Microsoft), and whether students' homework goes to
// the Drive of the account they sign in with (0239).
export default async function SignInSettingsPage() {
  const denied = await guardTab("/dashboard/settings/sign-in");
  if (denied) return denied;
  const s = await getSignInSettings();
  return (
    <div className="space-y-5">
      <PageHeader title="Sign-in" description="Choose how students, parents and staff sign in. Everyone signs in with the email the institution has on record for them." />
      {s ? <SignInSettingsCard settings={s} /> : <p className="text-[14px] text-ink-500">Sign-in settings are not available.</p>}
    </div>
  );
}
