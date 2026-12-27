"use client";
import { createBrowserClient } from "@supabase/ssr";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

// The browser's Supabase client, with the session cookie shared across every product on the base domain
// (needed for the authenticator-app steps, which talk to Supabase directly).
export function browserDb() {
  const host = window.location.hostname;
  const domain = host === BASE || host.endsWith("." + BASE) ? "." + BASE : undefined;
  return createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, domain ? { cookieOptions: { domain } } : undefined);
}

export function Frame({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-16 items-center gap-2.5 px-4 sm:px-6">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/eternity-wordmark.webp" alt="Eternity" width={77} height={19} className="block h-[19px] w-auto" />
        <span className="text-[14px] text-cx-muted">Operations</span>
        <form action="/auth/signout" method="post" className="ml-auto"><button className="text-[13px] text-cx-text-2 hover:text-cx-text">Sign out</button></form>
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pt-[10vh]">
        <div className="w-full max-w-[420px]">
          <h1 className="text-[24px] font-semibold leading-8 text-cx-text">{title}</h1>
          {sub && <p className="mb-5 mt-1 text-[14px] leading-6 text-cx-muted">{sub}</p>}
          {children}
        </div>
      </main>
    </div>
  );
}

export const safeGo = (next: string) => (next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/home");
