import { NextResponse, type NextRequest } from "next/server";
import { safeNext } from "@/lib/safe-next";
import { currentPerson } from "@/lib/auth/second-step";
import { plainPerson, needsDeviceName } from "@/lib/auth/fingerprint-scope";
import { markDeviceOk, noticeNewDevice, parseUa, registerDevice, sessionAlive } from "@/lib/auth/device";
import { pinSetter, pinState } from "@/lib/auth/pin";

// Every signed-in page load first passes here once per session (the proxy sends it): this browser is registered as a
// device (IP, browser, OS, city). A device with no name yet is sent to /device/name: required for office / position
// logins; students, parents and teachers skip it entirely (owner, 8 Dec). A new device on a position login also raises a notice.
export async function GET(request: NextRequest) {
  const next = safeNext(request.nextUrl.searchParams.get("next"));
  const go = (path: string) => NextResponse.redirect(new URL(path, request.nextUrl.origin));
  const p = await currentPerson();
  if (!p?.sessionId) return go(`/login?next=${encodeURIComponent(next)}`);
  if (!p.done) return go(`/verify-2step?next=${encodeURIComponent(next)}`);
  // signed out from "My devices" or by the head: the session is gone, the token only lingers
  if (!(await sessionAlive(p.sessionId))) return go("/auth/signout");
  // an institution person who still has an old password chooses a PIN now, once (1062); after that the password stops working
  if ((await pinState(p.id)).hasPassword && (await pinSetter())) return go(`/pin/set?next=${encodeURIComponent(next)}`);
  const reg = await registerDevice(p.id, p.sessionId);
  if (!reg) { await markDeviceOk(p.sessionId); return go(next); }   // never lock anyone out because of this
  const plain = await plainPerson(p.id);
  if (reg.isNew && !plain) await noticeNewDevice(p.id, reg.deviceId, parseUa(request.headers.get("user-agent")));
  if (!reg.name && await needsDeviceName(p.id)) return go(`/device/name?next=${encodeURIComponent(next)}`);
  await markDeviceOk(p.sessionId);
  return go(next);
}
