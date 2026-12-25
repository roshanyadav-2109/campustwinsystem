import "server-only";

// Calls to payment gateways leave from one fixed address (infra/gw-relay), which a gateway or bank can be told to accept. With
// GW_RELAY_URL and GW_RELAY_SECRET on the Worker the call goes through the relay, signed; without either it goes direct.
export const RELAY_ADDRESS = "62.72.29.5";
export const relayConfigured = () => !!(process.env.GW_RELAY_URL && process.env.GW_RELAY_SECRET);

const bytes = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

export async function gwFetch(url: string, init: RequestInit & { body?: string } = {}): Promise<Response> {
  const relay = process.env.GW_RELAY_URL, secret = process.env.GW_RELAY_SECRET;
  if (!relay || !secret) return fetch(url, init);
  const method = (init.method ?? "GET").toUpperCase(), target = new URL(url).href, time = String(Math.floor(Date.now() / 1000));
  const digest = hex(await crypto.subtle.digest("SHA-256", bytes.encode(init.body ?? "")));
  const key = await crypto.subtle.importKey("raw", bytes.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const headers = new Headers(init.headers);
  headers.set("x-relay-target", target);
  headers.set("x-relay-time", time);
  headers.set("x-relay-sign", hex(await crypto.subtle.sign("HMAC", key, bytes.encode(`${time}\n${method}\n${target}\n${digest}`))));
  const r = await fetch(relay, { ...init, method, headers, redirect: "manual" });
  // the relay's own refusal is not the gateway's answer (a 401 must not read as "wrong keys"); 429 is left for the retry
  if (r.headers.get("x-relay-error") && r.status !== 429) {
    console.log("gateway relay refused", r.status, new URL(target).hostname);
    throw new Error("gateway relay");
  }
  return r;
}
