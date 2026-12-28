import { redirect } from "next/navigation";
import { currentPerson } from "@/lib/auth/second-step";
import { myDeviceList, sessionAlive } from "@/lib/auth/device";
import { AuthShell } from "@/components/auth/shell";
import { DevicesList } from "./devices-list";

// "My devices": every computer or phone that has signed in to this login, with its name, browser and place.
export default async function DevicesPage() {
  const p = await currentPerson();
  if (!p) redirect(`/login?next=${encodeURIComponent("/devices")}`);
  if (!p.done) redirect(`/verify-2step?next=${encodeURIComponent("/devices")}`);
  // signed out from another device: this page does not wait for the next check of the session (/device/check)
  if (!(await sessionAlive(p.sessionId))) redirect("/auth/signout");
  const devices = await myDeviceList(p.id);
  return (
    <AuthShell title="" wide>
      <DevicesList initial={devices} email={p.email} />
    </AuthShell>
  );
}
