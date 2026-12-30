"use client";
import { useCallback, useEffect, useRef, useState } from "react";

// Where the call is heard. A phone sends the sound of a call to the device whose microphone is used, so choosing here means choosing that microphone.
// Android names them Speakerphone, Headset earpiece, Wired headset, Bluetooth headset; an iPhone names itself and what is connected.
export type Route = "phone" | "speaker" | "bluetooth" | "headphones";
type Device = Pick<MediaDeviceInfo, "kind" | "label" | "deviceId">;
export type Way = { route: Route; id: string };
const BLUE = /bluetooth|airpods|buds|hands-?free|a2dp/i, WIRED = /head-?(phone|set)|ear-?phone|wired|usb/i;
const kindOf = (n: string): Route => (/earpiece/i.test(n) ? "phone" : BLUE.test(n) ? "bluetooth" : WIRED.test(n) ? "headphones" : "speaker");
/** What can be chosen, each once, in the order people look for them. */
export function waysOf(devices: Device[]): Way[] {
  const mics = devices.filter((d) => d.kind === "audioinput" && d.label && d.deviceId && !["default", "communications"].includes(d.deviceId)).map((d) => ({ route: kindOf(d.label), id: d.deviceId }));
  return (["bluetooth", "headphones", "phone", "speaker"] as const).flatMap((r) => mics.find((m) => m.route === r) ?? []);
}
/** Where the phone sends it by itself: what is connected, else the speaker. */
export function routeOf(devices: Device[]): Route {
  const all = devices.filter((d) => d.kind !== "videoinput").map((d) => kindOf(d.label));
  return all.includes("bluetooth") ? "bluetooth" : all.includes("headphones") ? "headphones" : "speaker";
}
export function useRoute(on: boolean, listenOn: (id: string | null) => Promise<boolean>) {
  const [route, setRoute] = useState<Route>("speaker"), [ways, setWays] = useState<Way[]>([]), had = useRef<string>("");
  useEffect(() => {
    const m = navigator.mediaDevices; if (!on || !m?.enumerateDevices) return;
    let gone = false; had.current = "";
    const look = () => void m.enumerateDevices().then((d) => {
      if (gone) return; const w = waysOf(d), now = w.map((x) => x.route).join(); setWays(w);
      if (now === had.current) return; // something was connected or taken away: the phone chooses again, as in any call
      const first = !had.current; had.current = now || "-"; setRoute(routeOf(d)); if (!first) void listenOn(null);
    }).catch(() => {});
    look(); m.addEventListener?.("devicechange", look); return () => { gone = true; m.removeEventListener?.("devicechange", look); };
  }, [on, listenOn]);
  const choose = useCallback(async (w: Way) => { const old = route; setRoute(w.route); if (!(await listenOn(w.id))) setRoute(old); }, [route, listenOn]);
  return { route, ways, choose };
}
