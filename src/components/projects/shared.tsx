"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Done } from "@/app/dashboard/projects/actions";

// Runs a project action, shows its answer and refreshes the page when it worked.
export function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (f: () => Promise<Done>, after?: (r: Done) => void) =>
    start(async () => {
      const r = await f();
      setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
      after?.(r);
    });
  return { pending, msg, run, setMsg };
}

export function Msg({ msg }: { msg: { ok: boolean; text: string } | null }) {
  if (!msg) return null;
  return <p role={msg.ok ? "status" : "alert"} className={`text-[13px] ${msg.ok ? "text-up" : "text-down"}`}>{msg.text}</p>;
}

export const dateIn = (v: string | null | undefined) => (v ? v.slice(0, 10) : "");
export const when = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
};
// datetime-local value in India time from an ISO time, and back
export const localIn = (iso: string | null | undefined) => {
  if (!iso) return "";
  return new Date(new Date(iso).getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 16);
};
export const localOut = (v: string) => (v ? `${v}:00+05:30` : null);
export const size = (n: number | null | undefined) => (n == null ? "" : n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
