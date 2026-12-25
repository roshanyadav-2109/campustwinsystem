import { redirect } from "next/navigation";
import { currentPerson } from "@/lib/auth/second-step";
import { currentDeviceHash, devicesOf } from "@/lib/auth/device";
import { AuthShell } from "@/components/auth/shell";
import { DevicesList } from "./devices-list";

// "My devices": every computer or phone that has signed in to this login, with its name, browser, IP and city.
export default async function DevicesPage() {
  const p = await currentPerson();
  if (!p) redirect(`/login?next=${encodeURIComponent("/devices")}`);
  if (!p.done) redirect(`/verify-2step?next=${encodeURIComponent("/devices")}`);
  const devices = await devicesOf(p.id, await currentDeviceHash());
  return (
    <AuthShell title="My devices" email={p.email} wide>
      <p className="mt-2 text-[15px] leading-6">Every phone and computer signed in to your account. Sign out any you don&apos;t recognise or no longer use.</p>
      <DevicesList initial={devices} />
    </AuthShell>
  );
}
