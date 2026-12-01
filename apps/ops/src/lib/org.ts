import "server-only";
import { cookies, headers } from "next/headers";
import { ORG_COOKIE } from "@/lib/supabase";

/** Remembers the chosen institution for Operations (host-only cookie: CampusTwin keeps its own choice per address).
 *  Only a server action or route handler may call this. The database honours the choice only where the person is a member. */
export async function rememberInstitution(slug: string) {
  const host = (await headers()).get("host");
  (await cookies()).set(ORG_COOKIE, slug, { httpOnly: true, sameSite: "lax", secure: host?.split(":")[0] !== "localhost", path: "/", maxAge: 60 * 60 * 24 * 365 });
}
