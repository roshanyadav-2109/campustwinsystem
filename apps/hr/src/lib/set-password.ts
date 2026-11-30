import "server-only";
import { serviceClient } from "@/lib/service";

export const TOKEN_RE = /^[0-9a-f]{48}$/;

/** The email a good (unused, unexpired, login still without a password) link is for, else null. Does not use the link. */
export async function peekSetPassword(token: string): Promise<{ userId: string; email: string } | null> {
  if (!TOKEN_RE.test(token)) return null;
  const core = serviceClient("core");
  const { data } = await serviceClient("hr").rpc("setpw_peek" as never, { p_token: token } as never);
  if (typeof data !== "string") return null;
  const { data: u } = await core.auth.admin.getUserById(data);
  return u?.user?.email ? { userId: data, email: u.user.email } : null;
}
