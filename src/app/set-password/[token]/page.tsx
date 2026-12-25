import { coreClient } from "@/lib/auth/core-client";
import { AuthShell } from "@/components/auth/shell";
import { SetPasswordForm } from "./set-password-form";
import { headers } from "next/headers";
import { slugFromHost } from "@/lib/host-slug";
import { campusOrigin } from "@/lib/web-address";

// The one-time link an institution gives a person: choose (or reset) a 6-digit PIN, then sign in with email + PIN (1062).
export default async function SetPassword({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { data } = /^[0-9a-f]{48}$/.test(token) ? await coreClient().rpc("pin_link_peek" as never, { p_token: token } as never) : { data: null };
  if (!data) {
    return (
      <AuthShell title="This link doesn't work">
        <p className="mt-3 text-[14px] leading-6 text-cx-text-2">It may have been used already, or it is more than 24 hours old. Ask your institution&apos;s office for a new link, or sign in.</p>
        <a href="/login" className="mt-6 flex h-10 w-full items-center justify-center rounded-md bg-cx-text text-[14px] font-medium text-white hover:bg-black">Go to sign in</a>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Set your PIN">
      <p className="mt-2 text-[14px] leading-6 text-cx-text-2">Choose 6 digits that are easy for you to remember and hard for others to guess. You then sign in with your email and this PIN. The first time on a new computer or phone you confirm it once with Google or Microsoft.</p>
      <SetPasswordForm token={token} after={await signInAfter()} />
    </AuthShell>
  );
}

// The link is always on our address; once the PIN is set the person signs in at the institution's main address
// (its own address when it chose one and it is live, 0901).
async function signInAfter(): Promise<string> {
  const slug = slugFromHost((await headers()).get("host"));
  if (!slug || slug === "console") return "/login?pin=set";
  return `${await campusOrigin(slug)}/login?pin=set`;
}
