import { guardTab } from "@/lib/access";
import { SettingsHead } from "@/components/settings/kit";
import { None } from "@/components/student/record-list";
import { getSession } from "@/lib/session";
import { getSignInSettings } from "./actions";
import { SignInSettingsCard } from "./sign-in-settings";

// Settings → Sign-in: which accounts people sign in with (Google, Microsoft), and whether students' homework goes to
// the Drive of the account they sign in with (0239).
export default async function SignInSettingsPage() {
  const denied = await guardTab("/dashboard/settings/sign-in");
  if (denied) return denied;
  const [s, session] = await Promise.all([getSignInSettings(), getSession()]);
  const who = session?.school.higherEd ? "students and staff" : "students, parents and staff";
  return (
    <div>
      <SettingsHead title="Sign-in" />
      {s ? <SignInSettingsCard settings={s} who={who} /> : <None>We can&apos;t show sign-in settings right now</None>}
    </div>
  );
}
