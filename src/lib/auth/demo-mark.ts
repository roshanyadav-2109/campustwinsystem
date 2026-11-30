import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

// Marks a demo login (app_metadata.demo) so its password session skips the second step. Server code only, and only
// after the caller has checked the account is one of the institution's own demo accounts: never reachable from the browser.
export async function markDemoLogin(email: string): Promise<void> {
  const admin = createAdminClient();
  const { data: id } = await admin.rpc("auth_user_for_email" as never, { p_email: email } as never);
  if (id) await admin.auth.admin.updateUserById(id as unknown as string, { app_metadata: { demo: true } });
}
