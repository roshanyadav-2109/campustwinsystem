"use client";
// Cloudflare Turnstile on the public forms (sign-up, job applications): it proves a person is filling the form, usually
// without anything to click. It puts its answer in the form as "cf-turnstile-response"; the server checks it once
// (lib/turnstile.ts). After every submit it fetches a fresh answer, as one answer is good for one check only.
// The same file is in every product with public forms: change them all.
import { useEffect, useRef } from "react";

const SITE_KEY = "0x4AAAAAAGins_apAjXMtJU7";   // public: the widget "Eternity public forms" (campustwin.org and its subdomains)
const SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

type TS = { render(el: HTMLElement, o: Record<string, unknown>): string; reset(id: string): void; remove(id: string): void };
declare global { interface Window { turnstile?: TS } }

let loading: Promise<TS | null> | null = null;
function load(): Promise<TS | null> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise((ok) => {
    const s = document.createElement("script");
    s.src = SRC; s.async = true;
    s.onload = () => ok(window.turnstile ?? null);
    s.onerror = () => { loading = null; ok(null); };
    document.head.appendChild(s);
  });
  return loading;
}

export function Turnstile() {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let id: string | null = null;
    let gone = false;
    const form = box.current?.closest("form");
    // after the form has been read (the submit handlers run first), get a fresh answer for a next try
    const fresh = () => setTimeout(() => { if (id && window.turnstile) window.turnstile.reset(id); }, 0);
    form?.addEventListener("submit", fresh);
    void load().then((ts) => {
      if (!ts || gone || !box.current) return;
      id = ts.render(box.current, { sitekey: SITE_KEY, size: "flexible", appearance: "interaction-only", action: "public-form" });
    });
    return () => {
      gone = true;
      form?.removeEventListener("submit", fresh);
      if (id && window.turnstile) window.turnstile.remove(id);
    };
  }, []);
  return <div ref={box} className="min-h-0" />;
}
