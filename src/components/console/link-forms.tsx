"use client";
import { useActionState } from "react";
import type { LinkResult } from "@/app/console/link-actions";

// A console form for the account and link tools: runs the server action and shows its answer beside the button.
export function ActForm({ action, children, submit, className, btn }: {
  action: (prev: LinkResult, f: FormData) => Promise<LinkResult>; children?: React.ReactNode; submit: string; className?: string; btn: string;
}) {
  const [r, act, pending] = useActionState(action, null);
  return (
    <form action={act} className={className ?? "flex flex-wrap items-end gap-2"}>
      {children}
      <button className={btn} disabled={pending}>{pending ? "Working" : submit}</button>
      {r && <p role={r.ok ? "status" : "alert"} className={`text-[13px] ${r.ok ? "text-emerald-700" : "text-rose-700"}`}>{r.message}</p>}
    </form>
  );
}
