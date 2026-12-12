import { cookies } from "next/headers";
import { serviceClient } from "@/lib/service";
import { deviceHash, KEY_RE } from "@/lib/device";
import { TABLET_COOKIE } from "@/lib/device-signin";
import { TabletScreen, type Person } from "./tablet-screen";

export const metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

// The tablet's own sign-in page (0986): not set up yet -> the office's 6-digit code; set up -> photo tiles and the 4-number pad.
export default async function DevicePage({ searchParams }: { searchParams: Promise<{ locked?: string }> }) {
  const sp = await searchParams;
  const key = (await cookies()).get(TABLET_COOKIE)?.value ?? "";
  let screen: { device: { name: string; pin_required: boolean }; school: { name: string; colour: string | null; logo_url: string | null }; people: Person[] } | null = null;
  if (KEY_RE.test(key)) {
    const { data } = await serviceClient("public").rpc("ops_dev_screen" as never, { p_key_hash: await deviceHash(key) } as never);
    if ((data as { ok?: boolean } | null)?.ok) screen = data as unknown as typeof screen;
  }
  return <TabletScreen screen={screen} locked={sp.locked === "1"} />;
}
