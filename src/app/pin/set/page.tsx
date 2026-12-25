import { redirect } from "next/navigation";
import { safeNext } from "@/lib/safe-next";
import { AuthShell } from "@/components/auth/shell";
import { currentPerson } from "@/lib/auth/second-step";
import { pinSetter, pinState } from "@/lib/auth/pin";
import { SetPinForm } from "./set-pin-form";

// Choose or change your 6-digit PIN (1062). Someone who still has an old password is sent here once (src/app/device/check);
// after this the password no longer works.
export default async function SetPin({ searchParams }: { searchParams: Promise<{ next?: string; look?: string }> }) {
  const next = safeNext((await searchParams).next);
  // the demo build can preview this screen with ?look=1 (owner's design review); saving there does nothing
  if (process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1" && (await searchParams).look === "1") return (
    <AuthShell title="Set your PIN" email="parent.name@gmail.com">
      <p className="mt-1.5 text-[14px]">6 digits, easy for you, hard to guess.</p>
      <SetPinForm next={next} />
    </AuthShell>
  );
  const who = await pinSetter();
  if (!who) {
    const p = await currentPerson();
    const back = encodeURIComponent(`/pin/set?next=${encodeURIComponent(next)}`);
    redirect(!p ? `/login?next=${back}` : !p.done ? `/verify-2step?next=${back}` : next);
  }
  const s = await pinState(who.p.id);
  return (
    <AuthShell title={s.hasPin ? "Change your PIN" : "Set your PIN"} email={who.p.email}>
      <p className="mt-2 text-[14px] leading-6 text-cx-text-2">
        {s.hasPassword || who.p.password
          ? "Passwords are replaced by a 6-digit PIN."
          : "6 digits, easy for you, hard to guess."}
      </p>
      <SetPinForm next={next} />
    </AuthShell>
  );
}
