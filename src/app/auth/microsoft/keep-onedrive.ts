import "server-only";

// Keep a student's or parent's own OneDrive connected from their Microsoft sign-in (when the institution's files
// follow sign-in), so homework goes there with no separate connect step.
export async function keepOneDrive(userId: string, t: { refreshToken: string; email: string }): Promise<void> {
  const { savePersonalOneDriveConnection } = await import("@/lib/onedrive");
  await savePersonalOneDriveConnection(userId, t);
}
