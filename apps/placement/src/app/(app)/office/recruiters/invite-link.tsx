"use client";
import { useEffect, useState } from "react";

// A new invitation link arrives in the address fragment (#invite=...), which browsers never send to a server. Shown once, then removed.
export function InviteLink() {
  const [v, setV] = useState<string | null>(null);
  useEffect(() => {
    const h = new URLSearchParams(window.location.hash.slice(1)).get("invite");
    if (h && /^https:\/\/[^\s]+\/join\/rinv_[0-9a-f]{48}$/.test(h)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the fragment is only readable in the browser after load
      setV(h);
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);
  if (!v) return null;
  return (
    <div role="status" className="rounded-md border border-cx-line bg-cx-card p-4">
      <p className="text-[13.5px] font-medium text-cx-text">Invitation link: copy it now and send it to the recruiter. It works once, for 7 days, and only for the invited email.</p>
      <code className="mt-2 block select-all break-all rounded bg-cx-bg px-3 py-2 text-[13px] text-cx-text">{v}</code>
      <button type="button" className="mt-2 text-[13px] text-cx-link hover:underline" onClick={() => navigator.clipboard?.writeText(v)}>Copy</button>
      <button type="button" className="ml-4 mt-2 text-[13px] text-cx-muted hover:underline" onClick={() => setV(null)}>Done</button>
    </div>
  );
}
