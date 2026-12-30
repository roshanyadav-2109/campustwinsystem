"use client";
import { useEffect, useState } from "react";

// Where the call is heard, for the first button's picture and name. The phone chooses this itself; the browser only tells us the names of what is
// connected (once the microphone is allowed) and when that changes. Android lists headsets among the microphones, others name the output.
export type Route = "speaker" | "bluetooth" | "headphones";
type Device = Pick<MediaDeviceInfo, "kind" | "label" | "deviceId">;
const BLUE = /bluetooth|airpods|buds|hands-?free|a2dp/i, WIRED = /head-?(phone|set)|ear-?phone|wired/i;
export function routeOf(devices: Device[]): Route {
  const names = devices.filter((d) => d.kind !== "videoinput" && !/earpiece/i.test(d.label)).map((d) => d.label); // "Headset earpiece" is the phone's own
  return names.some((n) => BLUE.test(n)) ? "bluetooth" : names.some((n) => WIRED.test(n)) ? "headphones" : "speaker";
}
export function useRoute(on: boolean): Route {
  const [route, setRoute] = useState<Route>("speaker");
  useEffect(() => {
    const m = navigator.mediaDevices; if (!on || !m?.enumerateDevices) return;
    let gone = false; const look = () => void m.enumerateDevices().then((d) => { if (!gone) setRoute(routeOf(d)); }).catch(() => {});
    look(); m.addEventListener?.("devicechange", look); return () => { gone = true; m.removeEventListener?.("devicechange", look); };
  }, [on]);
  return route;
}
