"use client";
import Form from "next/form";
import { startWaiting } from "@/components/waiting";

/** Filters of a list: light grey blocks in one row. Picking from a list works at once; typing waits for Enter or the search mark. */
export function Filters({ action, children, className = "" }: { action: string; children: React.ReactNode; className?: string }) {
  return (
    <Form action={action} className={`mb-3 flex flex-wrap items-center gap-2 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:[scrollbar-width:none] ${className}`}
      onChange={(e) => { if (e.target instanceof HTMLSelectElement) { startWaiting(); e.currentTarget.requestSubmit(); } }}>
      {children}
    </Form>
  );
}
