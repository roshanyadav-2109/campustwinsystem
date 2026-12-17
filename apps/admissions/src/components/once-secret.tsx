"use client";
import { useEffect, useState } from "react";

// A new API key or signing secret arrives in the address fragment (#key=... or #secret=...), which browsers never send to any server.
// It is shown once, then removed from the address bar.
export function OnceSecret() {
  const [v, setV] = useState<{ label: string; value: string } | null>(null);
  useEffect(() => {
    const h = new URLSearchParams(window.location.hash.slice(1));
    const key = h.get("key"), secret = h.get("secret"), link = h.get("link");
    if (link) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reading the address fragment is only possible in the browser after load
      setV({ label: "Access link (send it to the partner; it works for 7 days)", value: link });
      window.history.replaceState(null, "", window.location.pathname);
    } else if (key || secret) {
      setV({ label: key ? "API key" : "Signing secret", value: (key ?? secret) as string });
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);
  if (!v) return null;
  return (
    <div role="status" className="mb-4 rounded-md border border-cx-line bg-cx-card p-4">
      <p className="text-[13.5px] font-medium text-cx-text">{v.label}: copy it now. It is shown only once and cannot be looked up again.</p>
      <code className="mt-2 block select-all break-all rounded bg-cx-bg px-3 py-2 text-[13px] text-cx-text">{v.value}</code>
      <button type="button" className="mt-2 text-[13px] text-cx-link hover:underline" onClick={() => navigator.clipboard?.writeText(v.value)}>Copy</button>
      <button type="button" className="ml-4 mt-2 text-[13px] text-cx-muted hover:underline" onClick={() => setV(null)}>I have saved it</button>
    </div>
  );
}
