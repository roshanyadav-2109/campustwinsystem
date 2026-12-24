"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Btn } from "@/ui/parts";
import { Icon } from "@/ui/kit";
import { dismissGoLive } from "@/app/dashboard/settings/golive-actions";

// Hides the set-up list for everyone at this institution, or shows it again.
export function GoLiveDismiss({ show = false }: { show?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-wrap items-center gap-2">
      {error && <span role="alert" className="kc-warn"><Icon name="warning-circle" size={18} />{error}</span>}
      <Btn size={28} kind={show ? "secondary" : "quiet"} disabled={pending} title={show ? undefined : "Hides this list for everyone here. You can show it again from Settings."}
        onClick={() => start(async () => {
          setError(null);
          const r = await dismissGoLive(show);
          if (!r.ok) { setError(r.error ?? "Could not save."); return; }
          router.refresh();
        })}>
        {pending ? "Saving" : show ? "Show what is left to set up" : "Hide this list"}
      </Btn>
    </span>
  );
}
