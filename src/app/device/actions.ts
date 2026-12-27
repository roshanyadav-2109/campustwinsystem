"use server";
import { headers } from "next/headers";
import { safeNext } from "@/lib/safe-next";
import { coreClient } from "@/lib/auth/core-client";
import { currentPerson } from "@/lib/auth/second-step";
import { needsDeviceName } from "@/lib/auth/fingerprint-scope";
import { currentDeviceHash, devicesOf, markDeviceOk, myDeviceList, sessionAlive, type MyDevice } from "@/lib/auth/device";
import { logSignInAttempt } from "@/lib/access-log";

type Fail = { ok: false; error: string };
const NO: Fail = { ok: false, error: "Sign in again to continue." };

// (a device signed out from another place can do nothing here, even while its page is still open)
async function me() { const p = await currentPerson(); return p && p.done && p.sessionId && (await sessionAlive(p.sessionId)) ? p : null; }
async function thisDevice(userId: string): Promise<string | null> {
  const h = await currentDeviceHash();
  if (!h) return null;
  const rows = await devicesOf(userId, h);
  return rows.find((r) => r.this)?.id ?? null;
}

/** "New device - name this computer". */
export async function nameDevice(name: string, next: string): Promise<{ ok: true; to: string } | Fail> {
  const p = await me();
  if (!p) return NO;
  const n = String(name ?? "").trim();
  if (n.length < 2 || n.length > 60) return { ok: false, error: "Give it a name of 2 to 60 letters, like Accounts office PC." };
  const id = await thisDevice(p.id);
  if (!id) return { ok: false, error: "This browser isn't registered yet. Reload the page." };
  const { data } = await coreClient().rpc("device_rename", { p_user: p.id, p_device: id, p_name: n });
  if (!data) return { ok: false, error: "The name couldn't be saved. Try again." };
  await markDeviceOk(p.sessionId);
  return { ok: true, to: safeNext(next) };
}

/** Skip naming: allowed for students, parents and teachers only; office and position logins must name the device. */
export async function skipDevice(next: string): Promise<{ ok: true; to: string } | Fail> {
  const p = await me();
  if (!p) return NO;
  if (await needsDeviceName(p.id)) return { ok: false, error: "An office login must name its device." };
  const h = await currentDeviceHash();
  if (h) await coreClient().rpc("device_skip", { p_user: p.id, p_key_hash: h });
  await markDeviceOk(p.sessionId);
  return { ok: true, to: safeNext(next) };
}

// ---------------------------------------------------------------- My devices
export async function myDevices(): Promise<{ ok: true; devices: MyDevice[] } | Fail> {
  const p = await me();
  if (!p) return NO;
  return { ok: true, devices: await myDeviceList(p.id) };
}
export async function renameDevice(id: string, name: string): Promise<{ ok: true } | Fail> {
  const p = await me();
  if (!p) return NO;
  const n = String(name ?? "").trim();
  if (n.length < 2 || n.length > 60) return { ok: false, error: "Give it a name of 2 to 60 letters." };
  const { data } = await coreClient().rpc("device_rename", { p_user: p.id, p_device: id, p_name: n });
  return data ? { ok: true } : { ok: false, error: "The name couldn't be saved." };
}
export async function signOutDevice(id: string): Promise<{ ok: true; self: boolean } | Fail> {
  const p = await me();
  if (!p) return NO;
  const mine = await devicesOf(p.id, await currentDeviceHash());
  const row = mine.find((d) => d.id === id);
  if (!row) return { ok: false, error: "That device isn't yours." };
  await coreClient().rpc("device_revoke", { p_user: p.id, p_device: id });
  await logSignInAttempt({ headers: await headers() }, { ok: true, email: p.email, userId: p.id, reason: `device_signed_out:${row.name ?? row.browser ?? "device"}`.slice(0, 80), kind: "sign_out" });
  return { ok: true, self: row.this };
}
export async function signOutOtherDevices(): Promise<{ ok: true; count: number } | Fail> {
  const p = await me();
  if (!p) return NO;
  const h = await currentDeviceHash();
  if (!h) return { ok: false, error: "This browser isn't registered yet. Reload the page." };
  const { data } = await coreClient().rpc("device_revoke_others", { p_user: p.id, p_keep_key_hash: h });
  return { ok: true, count: Number(data ?? 0) };
}
