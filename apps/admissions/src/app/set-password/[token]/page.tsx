import { coreService } from "@/lib/auth/service";
import { AuthFrame } from "@/components/auth-frame";
import { SetPasswordForm } from "./form";

export const metadata = { title: "Set your password" };
export const dynamic = "force-dynamic";

export default async function SetPassword({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ org?: string }> }) {
  const { token } = await params;
  void (await searchParams);
  const after = undefined;
  const ok = /^[0-9a-f]{20,80}$/.test(token) && !!(await coreService().rpc("password_set_peek", { p_token: token })).data;
  if (!ok) {
    return (
      <AuthFrame title="This link no longer works" sub="It has been used, or it is older than 24 hours. Ask your administrator to make a new one.">
        <a href="/login" className="text-[13.5px] font-medium text-cx-link hover:underline">Go to sign in</a>
      </AuthFrame>
    );
  }
  return (
    <AuthFrame title="Set your password" sub="At least 10 characters. After this you will set up a second step.">
      <SetPasswordForm token={token} after={after} />
    </AuthFrame>
  );
}
