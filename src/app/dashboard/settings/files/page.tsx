import { guardTab } from "@/lib/access";
import { PageHeader } from "@/components/ui/page-header";
import { getFilePolicy } from "@/lib/files/homework-files";
import { FileSettings } from "@/components/settings/file-settings";
import { RetentionSettings } from "@/components/settings/retention-settings";
import { getRetentionPage } from "@/lib/files/retention";
import { getFileRoles } from "@/lib/files/file-roles";

// Settings → Files and storage: which kinds of homework file are allowed and how big; how long files are kept (0236).
// Every file is kept in CampusTwin storage (owner, 13 Dec 2026).
export default async function FileSettingsPage() {
  const denied = await guardTab("/dashboard/settings/files");
  if (denied) return denied;
  const [policy, keep, roles] = await Promise.all([getFilePolicy(), getRetentionPage(), getFileRoles()]);

  return (
    <div className="space-y-5">
      <PageHeader title="Files and storage" description="Files are kept in CampusTwin storage, separate for your institution. Which kinds are allowed and how big they can be." />
      {policy ? <FileSettings policy={policy} canStorage={roles.storage} canRules={roles.homework} /> : <p className="text-[14px] text-ink-500">File settings are not available.</p>}
      {keep.retention && <RetentionSettings retention={keep.retention} holds={keep.holds} due={keep.due} canEdit={roles.storage} />}
    </div>
  );
}
