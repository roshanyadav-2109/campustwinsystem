"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Re-reads the page every `seconds` while the tab is visible (live board). No polling in a hidden tab.
export function AutoRefresh({ seconds = 20 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => { if (!document.hidden) router.refresh(); }, seconds * 1000);
    return () => clearInterval(id);
  }, [router, seconds]);
  return null;
}
