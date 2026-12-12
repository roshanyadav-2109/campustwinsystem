import { notFound } from "next/navigation";
import { IS_SANDBOX_BUILD, sandboxReady, demoLogins } from "@/lib/sandbox";
import { DemoButtons } from "./demo-buttons";

// The DEMO environment's sign-in page: one button per role, no password or second step (src/lib/sandbox.ts: impossible on
// live). A 404 everywhere else.
export const dynamic = "force-dynamic";

export default async function SandboxPage() {
  if (!IS_SANDBOX_BUILD || !(await sandboxReady())) notFound();
  const logins = await demoLogins();
  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="text-[22px] font-semibold text-ink-900">Eternity demo environment</h1>
      <p className="mt-2 text-[14px] text-ink-600">
        A copy of the QA group on its own database. Payments use the test gateway (no real money) and no email, SMS or WhatsApp
        message ever leaves. Pick a role to sign in as it.
      </p>
      <DemoButtons logins={logins} base={process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org"} suffix={process.env.NEXT_PUBLIC_HOST_SUFFIX || ""} />
    </main>
  );
}
