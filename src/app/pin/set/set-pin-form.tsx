"use client";
import { setMyPin } from "@/app/pin/actions";
import { PinPair } from "@/components/auth/pin-pair";

export function SetPinForm({ next, title }: { next: string; title?: string }) {
  return <PinPair submit={(pin, again) => setMyPin(pin, again, next)} label="Save PIN" title={title} />;
}
