import { redirect } from "next/navigation";
import { currentPerson } from "@/lib/auth/second-step";
import { myDeviceList } from "@/lib/auth/device";
import { AuthShell } from "@/components/auth/shell";
import { DevicesList } from "./devices-list";

// "My devices": every computer or phone that has signed in to this login, with its name, browser and place.
export default async function DevicesPage() {
  const p = await currentPerson();
  if (!p) redirect(`/login?next=${encodeURIComponent("/devices")}`);
  if (!p.done) redirect(`/verify-2step?next=${encodeURIComponent("/devices")}`);
  const devices = await myDeviceList(p.id);
  return (
    <AuthShell title="" wide>
      <DevicesList initial={devices} email={p.email} />
    </AuthShell>
  );
}
