"use client";
import { useEffect } from "react";
import { logView } from "@/lib/access-log-client";

// Records that a sensitive record was opened (once per person per 10 minutes,
// decided by the database). Renders nothing; sent after the page has shown.
export function AccessBeacon({ entity, id, label }: { entity: string; id?: string | number | null; label?: string | null }) {
  useEffect(() => { logView(entity, id ?? null, label ?? null); }, [entity, id, label]);
  return null;
}
