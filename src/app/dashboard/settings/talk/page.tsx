import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { TalkSettingsCard } from "@/components/talk/settings";

// Settings → TALK: the forum's name, who takes part, categories and moderators (colleges and universities only).
export default async function TalkSettingsPage() {
  const denied = await guardTab("/dashboard/settings/talk");
  if (denied) return denied;
  const session = await getSession();
  if (!session) return null;
  if (!session.school.higherEd) return <EmptyState art="nothing-yet" title="For colleges and universities" />;
  return (
    <div className="space-y-5">
      <PageHeader title={session.school.talkName ?? "TALK"} description="The community forum of your college or university: its name, who takes part, categories and moderators." />
      <TalkSettingsCard />
    </div>
  );
}
