import { redirect } from "next/navigation";
import { consoleState } from "@/lib/support";
import { secondStepPage } from "@/lib/auth/second-step";
import { createAdminClient } from "@/lib/supabase/admin";
import { TopBar, ConsoleFooter } from "@/components/console/topbar";
import { AcceptInvite } from "@/components/console/team-forms";

// Team gate + the global chrome (dark top bar, footer). Each section supplies its own Shell underneath, so the left
// navigation switches to match context. 1001: an active member of our team who has passed the second step in this
// session; someone with an open invite sees it here and accepts it.
export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  const s = await consoleState();
  if (s.state === "out") redirect("/login?next=/console");
  if (s.state === "step") redirect(`${await secondStepPage(s.userId)}?next=/console`);
  if (s.state === "none") {
    // Signed in with an account that isn't on the team (sessions are shared across *.campustwin.org): explain, don't
    // redirect, or /login would bounce a signed-in visitor straight back here. An open invite for this email is shown.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data } = await (createAdminClient() as any).schema("core").rpc("console_invite_mine", { p_email: s.email });
    return <NoAccess email={s.email} invite={(data ?? null) as Invite | null} />;
  }
  const u = s.user;
  return (
    <div className="flex min-h-dvh flex-col bg-cx-bg text-cx-text">
      <TopBar owner={u.email} name={u.name} roles={u.roles} team={u.perms.includes("team.view")} />
      <div className="flex-1">{children}</div>
      <ConsoleFooter />
    </div>
  );
}

type Invite = { id: number; name: string; role_labels: string[]; invited_by: string; expires_at: string };

function NoAccess({ email, invite }: { email: string | null; invite: Invite | null }) {
  return (
    <div className="flex min-h-dvh flex-col bg-cx-bg">
      <header className="px-6 py-6 sm:px-10">
        <span className="inline-flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element -- static brand wordmark */}
          <img src="/brand/campustwin-wordmark.webp" alt="CampusTwin" className="h-6 w-auto" />
          <span className="border-l border-cx-line-strong pl-2.5 text-[14px] font-medium text-cx-text-2">Console</span>
        </span>
      </header>
      <main className="flex flex-1 justify-center px-6 pb-16 pt-[10vh]">
        <div className="w-full max-w-[400px]">
          {invite ? (
            <>
              <h1 className="text-[32px] font-semibold leading-10 text-cx-text">Join the CampusTwin console</h1>
              <p className="mt-3 text-[14px] leading-6 text-cx-text-2">
                {invite.invited_by} invited <span className="font-medium text-cx-text">{email}</span> as {invite.role_labels.join(", ")}.
                The invite is open until {new Date(invite.expires_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}.
                After you accept, the console asks you to set up an authenticator app.
              </p>
              <AcceptInvite id={invite.id} />
            </>
          ) : (
            <>
              <h1 className="text-[32px] font-semibold leading-10 text-cx-text">No console access</h1>
              <p className="mt-3 text-[14px] leading-6 text-cx-text-2">
                You&apos;re signed in as <span className="font-medium text-cx-text">{email ?? "an account"}</span>, which can&apos;t open the console.
                Sign out, then sign in with the account your access was granted to.
              </p>
              <a href="/auth/signout" className="mt-6 flex h-10 w-full items-center justify-center rounded-md bg-cx-text text-[14px] font-medium text-white transition-colors hover:bg-black">
                Sign out and switch account
              </a>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
