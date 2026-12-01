"use server";
import { headers } from "next/headers";
import { createAuthClient } from "@/lib/supabase/server";
import { demoAccountsFor, talkDemoAccountsFor } from "@/lib/demo";
import { slugFromHost } from "@/lib/host-slug";
import { createAdminClient } from "@/lib/supabase/admin";
import { markDemoLogin } from "@/lib/auth/demo-mark";

// Demo role sign-in, done on the server: the browser only names the demo role;
// the password stays a deployment secret (DEMO_PASSWORD), never in the page or
// the code. Only a demo account of the institution whose site this is: the
// account must be on that site's demo list AND its login must belong to that
// institution (its campus, or a campus of its university for a TALK forum).
async function signInDemo(email: string, allowedSchools: number[]): Promise<{ ok: true } | { ok: false }> {
  const password = process.env.DEMO_PASSWORD;
  if (!password || !email.toLowerCase().endsWith("kv.demo") || !allowedSchools.length) return { ok: false };
  const admin = createAdminClient();
  const { data: users } = await admin.rpc("demo_login_school" as never, { p_email: email } as never);
  const school = Number((users as unknown as number | null) ?? 0);
  if (!school || !allowedSchools.includes(school)) return { ok: false };
  // demo logins skip the 2-step check (marked here, on the server, after the checks above)
  await markDemoLogin(email);
  const supabase = await createAuthClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  return error ? { ok: false } : { ok: true };
}

export async function demoSignIn(email: string): Promise<{ ok: true } | { ok: false }> {
  const slug = slugFromHost((await headers()).get("host"));
  if (!slug || !demoAccountsFor(slug).some((a) => a.email === email)) return { ok: false };
  const { data: school } = await createAdminClient().from("school").select("id").eq("slug", slug).maybeSingle();
  return signInDemo(email, school ? [Number((school as { id: number }).id)] : []);
}

/** TALK forum sign-in (talk<short>.campustwin.org): any campus of that forum's institution. */
export async function talkDemoSignIn(email: string): Promise<{ ok: true } | { ok: false }> {
  const host = ((await headers()).get("host") ?? "").split(":")[0].toLowerCase();
  const label = host.split(".")[0];
  if (!talkDemoAccountsFor(label).some((a) => a.email === email)) return { ok: false };
  const admin = createAdminClient();
  const { data: space } = await admin.schema("talk" as never).from("talk_space" as never).select("school_id, university_id").eq("host_label", label).maybeSingle();
  const sp = space as unknown as { school_id: number | null; university_id: number | null } | null;
  if (!sp) return { ok: false };
  let schools: number[] = sp.school_id ? [Number(sp.school_id)] : [];
  if (sp.university_id) {
    const { data } = await admin.from("school").select("id").eq("university_id", sp.university_id);
    schools = ((data ?? []) as { id: number }[]).map((r) => Number(r.id));
  }
  return signInDemo(email, schools);
}
