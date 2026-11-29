import "server-only";

// Keep a student's or parent's own OneDrive connected from their Microsoft sign-in (when the institution's files
// follow sign-in). The OneDrive connection itself lives in @/lib/onedrive (0238).
export async function keepOneDrive(userId: string, t: { refreshToken: string; email: string }): Promise<void> {
  const { savePersonalOneDriveConnection } = await import("@/lib/onedrive");
  await savePersonalOneDriveConnection(userId, t);
}
