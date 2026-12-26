import { MarkBar } from "@/components/desk-mark";
import { createClient } from "@/lib/supabase";
import { btnGhost } from "@/components/ui";

export const metadata = { title: "No access" };

export default async function NoAccess() {
  const db = await createClient();
  const { data } = await db.auth.getClaims();
  const email = (data?.claims?.email as string | undefined) ?? null;
  return (
    <div className="flex min-h-dvh flex-col">
      <MarkBar />
      <main className="mx-auto mt-[12vh] w-full max-w-[460px] px-4">
        <h1 className="text-[22px] font-semibold text-cx-text">You do not have access yet</h1>
        <p className="mt-2 text-[14px] leading-6 text-cx-text-2">
          {email ? <>You are signed in as <b className="font-medium text-cx-text">{email}</b>, </> : "You are signed in, "}
          but no institution has added you to its help desk. Ask its desk admin to add you. To send a request, use the help page of your institution.
        </p>
        <form action="/auth/signout" method="post" className="mt-5">
          <button className={btnGhost}>Sign in with another account</button>
        </form>
      </main>
    </div>
  );
}
