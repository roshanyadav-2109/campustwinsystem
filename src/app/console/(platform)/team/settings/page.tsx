import { can, requirePerm } from "@/lib/support";
import { team } from "@/lib/console-team";
import { ZoneHeader } from "@/components/console/table";
import { Section } from "@/components/console/ui";
import { DomainsForm } from "@/components/console/team-forms";

export const metadata = { title: "Team settings" };

// Team rules (1001): the allowed company email domains (an Owner sets them), and the rules every member works under.
export default async function TeamSettingsPage() {
  const u = await requirePerm("team.view");
  const t = await team(u.email);
  const domains = t.allowed_domains ?? [];
  return (
    <div className="space-y-4">
      <ZoneHeader title="Team settings" />
      <div className="grid items-start gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <Section title="Allowed email domains" desc={domains.length ? "Invites go only to emails on these domains." : "None set: invites can go to any email for now."}>
            <DomainsForm domains={domains} editable={can(u, "settings")} />
          </Section>
        </div>
        <Section title="Rules for every member">
          <ul className="space-y-2.5 text-[13px] leading-5 text-cx-text-2">
            <li>Sign in with Google or Microsoft, then an authenticator code every new session.</li>
            <li>An invite works only for the email it was sent to, and ends after 7 days.</li>
            <li>At least one active Owner always remains. Admins manage everyone except Owners.</li>
            <li>Removing someone ends their access and sign-ins at once; their leads, quotes and institutions go to the person chosen.</li>
            <li>The owners&apos; personal accounts from before the team stay as break-glass Owners, kept for emergencies.</li>
            <li>Every action is in the activity log, with IP address and device.</li>
          </ul>
        </Section>
      </div>
    </div>
  );
}
