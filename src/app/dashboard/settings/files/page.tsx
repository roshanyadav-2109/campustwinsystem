import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { PageHeader } from "@/components/ui/page-header";
import { getFilePolicy } from "@/lib/files/homework-files";
import { FileSettings } from "@/components/settings/file-settings";

type SP = Promise<Record<string, string | string[] | undefined>>;
const REASONS: Record<string, string> = {
  not_allowed: "Only the principal or the office can connect Google Drive.",
  denied: "Google Drive was not connected because access was not allowed.",
};

// Settings → Files and storage: where homework files are kept, which kinds are allowed and how big.
export default async function FileSettingsPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/settings/files");
  if (denied) return denied;
  const session = (await getSession())!;
  const sp = await searchParams;
  const [policy, drive] = await Promise.all([
    getFilePolicy(),
    import("@/lib/gdrive").then((m) => m.driveStatus(session.schoolId)).catch(() => ({ connected: false } as { connected: boolean; email?: string; broken?: string })),
  ]);
  const note = sp.drive === "connected" ? { ok: true, text: "Google Drive is connected." }
    : sp.drive === "error" ? { ok: false, text: REASONS[String(sp.reason)] ?? "Google Drive could not be connected. Please try again." } : null;

  return (
    <div className="space-y-5">
      <PageHeader title="Files and storage" description="Teachers attach files to homework and students hand in files. Choose where the files are kept, which kinds are allowed and how big they may be." />
      {policy ? <FileSettings policy={policy} drive={drive} canEdit={!!session.isAdminScope} note={note} /> : <p className="text-[14px] text-ink-500">File settings are not available.</p>}
    </div>
  );
}
