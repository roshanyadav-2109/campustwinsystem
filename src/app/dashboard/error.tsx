"use client";
import { useEffect, useState } from "react";
import { unstable_isUnrecognizedActionError as isStaleAction } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Illustration } from "@/components/ui/empty";

// Shown when a page fails to load. A dropped connection is by far the commonest
// cause in a school, so that case gets its own picture and wording.
export default function AppError({ error, unstable_retry }: { error: Error & { digest?: string }; unstable_retry: () => void }) {
  // Read once on mount: a page that errored while the device was offline
  // should say so, rather than blame the site.
  const [offline] = useState(() => typeof navigator !== "undefined" && !navigator.onLine);

  // a page from before a deploy used an action the new server does not know: a reload fixes it
  const stale = isStaleAction(error);
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center">
      <Illustration name={offline ? "network-bad" : "error"} size={220} className="mb-5" />
      <h2 className="text-[15px] font-semibold text-ink-900">{stale ? "This page was updated" : offline ? "You're offline" : "Something went wrong"}</h2>
      <p className="mt-1 max-w-md text-[13px] text-ink-500">
        {stale
          ? "This page was updated. Please reload to continue."
          : offline
          ? "Check the Wi-Fi or mobile data, then try again."
          : "This page didn't load properly. Please try again in a moment."}
      </p>
      <div className="mt-5 flex gap-2">
        {stale ? <Button onClick={() => window.location.reload()}>Reload</Button> : <Button onClick={() => unstable_retry()}>Try again</Button>}
        <Button variant="subtle" onClick={() => (window.location.href = "/dashboard")}>Dashboard</Button>
      </div>
    </div>
  );
}
