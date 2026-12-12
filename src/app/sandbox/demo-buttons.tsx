"use client";
import { useState } from "react";
import { demoSignIn } from "./actions";
import type { DemoLogin } from "@/lib/sandbox";

export function DemoButtons({ logins, base, suffix }: { logins: DemoLogin[]; base: string; suffix: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState("");

  async function go(key: string, l: { email: string; host: string; path: string }) {
    setError(null);
    if (!l.email) { window.location.href = `https://${l.host}${suffix}.${base}${l.path}`; return; }
    setBusy(key);
    const r = await demoSignIn(l.email, l.host, l.path);
    if ("go" in r) { window.location.href = r.go; return; }
    setBusy(null);
    setError(r.error);
  }

  return (
    <div className="mt-6 space-y-6">
      {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>}
      <div className="overflow-hidden rounded-lg border border-ink-200 bg-white">
        {logins.length === 0 && <p className="px-4 py-6 text-[14px] text-ink-600">No demo logins are listed. Run demo.sh logins on the server.</p>}
        {logins.map((l, i) => (
          <button key={`${l.role}-${i}`} type="button" disabled={busy !== null} onClick={() => go(String(i), l)}
            className="flex w-full items-center justify-between gap-4 border-b border-ink-100 px-4 py-3 text-left last:border-b-0 hover:bg-ink-50 disabled:opacity-60">
            <span>
              <span className="block text-[14px] font-medium text-ink-900">{l.role}</span>
              <span className="block text-[13px] text-ink-600">{l.label}</span>
            </span>
            <span className="shrink-0 text-[12px] text-ink-500">{busy === String(i) ? "Signing in..." : `${l.host}${suffix}.${base}${l.path === "/" ? "" : l.path}`}</span>
          </button>
        ))}
      </div>
      <form className="rounded-lg border border-ink-200 bg-white p-4" onSubmit={(e) => { e.preventDefault(); void go("any", { email, host: "", path: "" }); }}>
        <label htmlFor="demo-email" className="block text-[13px] font-medium text-ink-800">Any other login of the demo</label>
        <p className="mt-0.5 text-[12px] text-ink-500">For example someone you just added. Opens their institution&apos;s portal.</p>
        <div className="mt-2 flex gap-2">
          <input id="demo-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com"
            className="min-w-0 flex-1 rounded-md border border-ink-300 px-3 py-2 text-[14px]" />
          <button type="submit" disabled={busy !== null} className="rounded-md bg-ink-900 px-4 py-2 text-[14px] font-medium text-white disabled:opacity-60">
            {busy === "any" ? "Signing in..." : "Sign in"}
          </button>
        </div>
      </form>
    </div>
  );
}
