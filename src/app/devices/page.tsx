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
  const devices = p.demo ? [] : await devicesOf(p.id, await currentDeviceHash());
  return (
    <AuthShell title="My devices" email={p.email} wide>
      <p className="mt-2 text-[14px] leading-6 text-cx-text-2">The computers and phones that have signed in to your login. Sign out one you don&apos;t recognise or no longer use.</p>
      <DevicesList initial={devices} />
    </AuthShell>
  );
}
