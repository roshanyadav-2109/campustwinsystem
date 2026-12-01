import { redirect } from "next/navigation";
import { PageHeader, Section } from "@/components/ui";
import { getTransport } from "@/lib/transport/data";
import { verifyPass } from "../actions";
import { VerifyPass } from "../_ui/verify";

export const metadata = { title: "Check a pass" };

// For drivers and conductors: check a rider's bus pass against the bus they run today.
export default async function CheckPassPage() {
  const t = await getTransport();
  if (!t.modules.transport || (!t.crew && !t.desk)) redirect("/home");
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Check a pass" sub="Checked against the bus you run today." />
      <Section><VerifyPass action={verifyPass} buses={[]} /></Section>
    </div>
  );
}
