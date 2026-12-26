import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { loose } from "@/lib/loose";
import { btnGhost } from "@/components/ui";

export const metadata = { title: "No access" };

export default async function NoAccess() {
  const db = await createClient();
  const { data } = await db.auth.getClaims();
  const email = (data?.claims?.email as string | undefined) ?? null;
  // Only a clean, empty answer means "no organisation". If the person does belong to one (an earlier lookup failed
  // and was wrongly shown as no access), or the lookup fails now, do not tell them they have no access.
  if (data?.claims) {
    const { data: mine, error } = await loose(db).rpc("my_org_list");
    if (error) throw new Error("Organisation lookup failed");
    if (Array.isArray(mine) && mine.length) redirect("/home");
  }
  // a person who has left an organisation keeps their payslips there
  const { data: former } = data?.claims ? await loose(db).rpc("former_orgs") : { data: null };
  if (Array.isArray(former) && former.length) redirect("/former");
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-12 items-center bg-cx-bar px-4 text-white">
        <span className="text-[15px] font-semibold">Eternity</span>
        <span className="ml-2 text-[15px] text-white/70">HR</span>
      </header>
      <main className="mx-auto mt-[12vh] w-full max-w-[460px] px-4">
        <h1 className="text-[22px] font-semibold text-cx-text">No organisation to open</h1>
        <p className="mt-2 text-[14px] leading-6 text-cx-text-2">
          {email ? <>You are signed in as <b className="font-medium text-cx-text">{email}</b>, </> : "You are signed in, "}
          but no organisation using Eternity HR lists you as a staff member or HR admin. Ask your HR team to add you with this email.
        </p>
        <form action="/auth/signout" method="post" className="mt-5">
          <button className={btnGhost}>Sign in with another account</button>
        </form>
      </main>
    </div>
  );
}
