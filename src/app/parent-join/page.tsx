import { AuthShell } from "@/components/auth/shell";
import { currentPerson } from "@/lib/auth/second-step";
import { cleanParentCode } from "@/lib/auth/parent-code";
import { ParentJoin } from "./parent-join";

// Parent sign-up with the code (or QR) from the school's slip. Public page: the code itself is checked on the server, with a
// throttle by address, before anything is shown.
export default async function ParentJoinPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const raw = typeof sp.c === "string" ? sp.c : "";
  const person = await currentPerson();
  return (
    <AuthShell title="Join as a parent">
      <p className="mt-2 text-[14px] leading-6 text-cx-text-2">Enter the code from the slip your child&apos;s institution gave you. You can then sign in with Google or Microsoft, or set a password.</p>
      <ParentJoin initial={cleanParentCode(raw) ?? ""} signedIn={!!person && person.done && !person.demo} signedInEmail={person?.email ?? ""} />
    </AuthShell>
  );
}
