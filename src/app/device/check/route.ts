import { PIN_DUE_COOKIE } from "@/lib/auth/pin";
import { NextResponse, type NextRequest } from "next/server";
import { safeNext } from "@/lib/safe-next";
import { coreClient } from "@/lib/auth/core-client";
import { currentPerson } from "@/lib/auth/second-step";
import { plainPerson, needsDeviceName } from "@/lib/auth/fingerprint-scope";
import { markDeviceOk, noticeNewDevice, parseUa, registerDevice, sessionAlive } from "@/lib/auth/device";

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
  // the main admin named at go-live: link this login to the account the first time it signs in (1064); never blocks sign-in
  await coreClient().rpc("main_admin_claim" as never, { p_user: p.id } as never).then(() => undefined, () => undefined);
  // no PIN yet: they go straight in; setting one up is offered, not forced (owner, 25 Dec 2026: "Set up or change PIN" in the menu)
  const reg = await registerDevice(p.id, p.sessionId);
  if (!reg) { await markDeviceOk(p.sessionId); return go(next); }   // never lock anyone out because of this
  const plain = await plainPerson(p.id);
  if (reg.isNew && !plain) await noticeNewDevice(p.id, reg.deviceId, parseUa(request.headers.get("user-agent")));
  if (!reg.name && await needsDeviceName(p.id)) return go(`/device/name?next=${encodeURIComponent(next)}`);
  await markDeviceOk(p.sessionId);
  // came from "First time here?" / "Forgot your PIN?": the PIN must be set before anything else (owner, 25 Dec 2026);
  // the dashboard sends them back to it until it is saved (src/app/dashboard/layout.tsx, src/app/pin/actions.ts)
  if (next.startsWith("/pin/set")) {
    const res = go(next);
    res.cookies.set(PIN_DUE_COOKIE, "1", { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 86400 });
    return res;
  }
  return go(next);
}
