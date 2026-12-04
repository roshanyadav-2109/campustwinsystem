"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { dismissGoLive } from "@/app/dashboard/settings/golive-actions";

// "Hide this" on the go-live card: hidden for everyone at this institution until shown again.
export function GoLiveDismiss({ show = false }: { show?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex items-center gap-2">
      {error && <span role="alert" className="text-[12px] text-down">{error}</span>}
      <button type="button" disabled={pending} className="text-[13px] font-medium text-[#2a5ee0] hover:underline disabled:opacity-50"
        onClick={() => start(async () => {
          const r = await dismissGoLive(show);
          if (!r.ok) { setError(r.error ?? "Could not save."); return; }
          router.refresh();
        })}>
        {pending ? "Saving…" : show ? "Show the go-live checklist" : "Hide this"}
      </button>
    </span>
  );
}
