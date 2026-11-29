import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { PageHeader } from "@/components/ui/page-header";
import { getFilePolicy } from "@/lib/files/homework-files";
import { FileSettings } from "@/components/settings/file-settings";
import { DriveInviteCard } from "@/components/settings/drive-invite";
import { RetentionSettings } from "@/components/settings/retention-settings";
import { getRetentionPage } from "@/lib/files/retention";

type SP = Promise<Record<string, string | string[] | undefined>>;
const REASONS: Record<string, string> = {
  not_allowed: "Only the principal or the office can connect a Drive.",
  denied: "The Drive was not connected because access was not allowed.",
  cancelled: "The Drive was not connected because access was not allowed.",
  not_set_up: "Connecting this Drive is not switched on yet for CampusTwin.",
};

// Settings → Files and storage: where homework files are kept, which kinds are allowed and how big; an email
// invite for connecting Google Drive from another device; how long files are kept (0236).
export default async function FileSettingsPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/settings/files");
  if (denied) return denied;
  const session = (await getSession())!;
  const sp = await searchParams;
  type St = { connected: boolean; email?: string; broken?: string };
  const [policy, drive, onedrive, keep] = await Promise.all([
    getFilePolicy(),
    import("@/lib/gdrive").then((m) => m.driveStatus(session.schoolId)).catch(() => ({ connected: false } as St)),
    import("@/lib/onedrive").then((m) => m.odStatus(session.schoolId)).catch(() => ({ connected: false } as St)),
    getRetentionPage(),
  ]);
  const note = sp.drive === "connected" ? { ok: true, text: "Google Drive is connected." }
    : sp.drive === "error" ? { ok: false, text: REASONS[String(sp.reason)] ?? "Google Drive could not be connected. Please try again." }
    : sp.onedrive === "connected" ? { ok: true, text: "OneDrive is connected." }
    : sp.onedrive === "error" ? { ok: false, text: REASONS[String(sp.reason)] ?? "OneDrive could not be connected. Please try again. Some organisations need their IT admin to allow CampusTwin once." } : null;

  return (
    <div className="space-y-5">
      <PageHeader title="Files and storage" description="Teachers attach files to homework and students hand in files. Choose where the files are kept, which kinds are allowed and how big they may be." />
      {policy ? <FileSettings policy={policy} drive={drive} onedrive={onedrive} canEdit={!!session.isAdminScope} note={note} /> : <p className="text-[14px] text-ink-500">File settings are not available.</p>}
      {session.isAdminScope && <DriveInviteCard invites={keep.invites} connected={{ google: drive.connected, microsoft: onedrive.connected }} />}
      {keep.retention && <RetentionSettings retention={keep.retention} holds={keep.holds} due={keep.due} canEdit={!!session.isAdminScope} />}
    </div>
  );
}
