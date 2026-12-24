import { guardTab } from "@/lib/access";
import { getFilePolicy } from "@/lib/files/homework-files";
import { FilesPage } from "@/components/settings/file-settings";
import { getRetentionPage } from "@/lib/files/retention";
import { getFileRoles } from "@/lib/files/file-roles";

// Settings → Files and storage: which kinds of homework file are allowed and how big; how long files are kept (0236).
// Every file is kept in CampusTwin storage (owner, 13 Dec 2026).
export default async function FileSettingsPage() {
  const denied = await guardTab("/dashboard/settings/files");
  if (denied) return denied;
  const [policy, keep, roles] = await Promise.all([getFilePolicy(), getRetentionPage(), getFileRoles()]);
  return <FilesPage policy={policy} canRules={roles.homework} canStorage={roles.storage} retention={keep.retention} holds={keep.holds} due={keep.due} />;
}
