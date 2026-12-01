import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { heldClaim, heldJoin } from "@/lib/gate";
import { btnGhost } from "@/components/ui";

export const metadata = { title: "No access" };
export const dynamic = "force-dynamic";

export default async function NoAccess() {
  const db = await createClient();
  const { data } = await db.auth.getClaims();
  const email = (data?.claims?.email as string | undefined) ?? null;
  // a student half-way through claiming their record goes back to finish it
  if (data?.claims?.sub && (await heldClaim())) redirect("/claim");
  const join = data?.claims?.sub ? await heldJoin() : null;
  if (join) redirect(`/join/${join}`);
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-12 items-center bg-cx-bar px-4 text-white">
        <span className="text-[15px] font-semibold">Eternity</span>
        <span className="ml-2 text-[15px] text-white/70">Placement</span>
      </header>
      <main className="mx-auto mt-[12vh] w-full max-w-[460px] px-4">
        <h1 className="text-[22px] font-semibold text-cx-text">No organisation to open</h1>
        <p className="mt-2 text-[14px] leading-6 text-cx-text-2">
          {email ? <>You are signed in as <b className="font-medium text-cx-text">{email}</b>, </> : "You are signed in, "}
          but this login has no placement access yet. Students: claim your record with your roll number and the code from your placement office. Recruiters: open the invitation link your placement office sent. Office staff: ask your TPO head to add you.
        </p>
        <p className="mt-3 text-[13.5px]"><a href="/claim" className="font-medium text-cx-link hover:underline">Claim a student record</a></p>
        <form action="/auth/signout" method="post" className="mt-5">
          <button className={btnGhost}>Sign in with another account</button>
        </form>
      </main>
    </div>
  );
}
