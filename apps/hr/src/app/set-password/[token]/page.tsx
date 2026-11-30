import { peekSetPassword } from "@/lib/set-password";
import { inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { setFirstPassword } from "./actions";

export const metadata = { title: "Set your password", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function SetPassword({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const email = (await peekSetPassword(token))?.email ?? null;
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-12 items-center bg-cx-bar px-4 text-white">
        <span className="text-[15px] font-semibold">Eternity</span><span className="ml-2 text-[15px] text-white/70">HR</span>
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pt-[12vh]">
        <div className="w-full max-w-[380px]">
          <h1 className="text-[24px] font-semibold leading-8 text-cx-text">Set your password</h1>
          {!email ? (
            <p className="mt-3 text-[14px] text-cx-muted">This link has expired or was already used. Ask your HR Head for a new one.</p>
          ) : (
            <>
              <p className="mb-6 mt-1 text-[14px] text-cx-muted">For {email}. After this you will set up a second step (a passkey or an authenticator app).</p>
              <div className="rounded-[10px] border border-cx-line bg-cx-card p-5">
                <ActionForm action={setFirstPassword} className="space-y-4">
                  <input type="hidden" name="token" value={token} />
                  <div><label htmlFor="password" className={labelCls}>New password</label><input id="password" name="password" type="password" autoComplete="new-password" required minLength={10} className={inputCls} /><p className="mt-1 text-[12px] text-cx-faint">At least 10 characters, nothing common.</p></div>
                  <div><label htmlFor="again" className={labelCls}>Type it again</label><input id="again" name="again" type="password" autoComplete="new-password" required minLength={10} className={inputCls} /></div>
                  <Submit className={`${btnPrimary} w-full`} pending="Saving">Set password</Submit>
                </ActionForm>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
