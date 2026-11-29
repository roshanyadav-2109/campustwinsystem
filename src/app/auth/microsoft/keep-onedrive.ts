import "server-only";

// Keep a student's or parent's own OneDrive connected from their Microsoft sign-in (when the institution's files
// follow sign-in). The OneDrive connection itself lives in @/lib/onedrive (savePersonalOneDriveConnection); until that
// is in place the token is not kept, sign-in still works, and their files go to school storage.
export async function keepOneDrive(userId: string, t: { refreshToken: string; email: string }): Promise<void> {
  void userId; void t;
}
