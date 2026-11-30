import { NextResponse, type NextRequest } from "next/server";
import { safeNext } from "@/lib/safe-next";
import { currentPerson } from "@/lib/auth/second-step";
import { plainPerson } from "@/lib/auth/fingerprint-scope";
import { markDeviceOk, noticeNewDevice, parseUa, registerDevice, sessionAlive } from "@/lib/auth/device";

// Every signed-in page load first passes here once per session (the proxy sends it): this browser is registered as a
// device (IP, browser, OS, city). A device with no name yet is sent to /device/name: required for office / position
// logins, optional ("Skip") for students, parents and teachers. A new device on a position login also raises a notice.
export async function GET(request: NextRequest) {
  const next = safeNext(request.nextUrl.searchParams.get("next"));
  const go = (path: string) => NextResponse.redirect(new URL(path, request.nextUrl.origin));
  const p = await currentPerson();
  if (!p?.sessionId) return go(`/login?next=${encodeURIComponent(next)}`);
  if (!p.done) return go(`/verify-2step?next=${encodeURIComponent(next)}`);
  // signed out from "My devices" or by the head: the session is gone, the token only lingers
  if (!(await sessionAlive(p.sessionId))) return go("/auth/signout");
  if (p.demo) { await markDeviceOk(p.sessionId); return go(next); }
  const reg = await registerDevice(p.id, p.sessionId);
  if (!reg) { await markDeviceOk(p.sessionId); return go(next); }   // never lock anyone out because of this
  const plain = await plainPerson(p.id);
  if (reg.isNew && !plain) await noticeNewDevice(p.id, reg.deviceId, parseUa(request.headers.get("user-agent")));
  if (!reg.name && (!plain || !reg.prompted)) return go(`/device/name?next=${encodeURIComponent(next)}`);
  await markDeviceOk(p.sessionId);
  return go(next);
}
