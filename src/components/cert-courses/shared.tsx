"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Done } from "@/app/dashboard/certification-courses/actions";

// Runs an action, shows its answer and refreshes the page when it worked.
export function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (f: () => Promise<Done | { ok: true; message?: string } | { ok: false; error: string }>, after?: (r: Done) => void) =>
    start(async () => {
      const r = (await f()) as Done;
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
