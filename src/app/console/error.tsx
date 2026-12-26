"use client";
import { EmptyState } from "@/components/ui/empty";

export default function ConsoleError() {
  return <EmptyState art="error" title="Could not load this page" hint="Try opening the console page again.">
    <button onClick={() => window.location.reload()}>Reload</button>
  </EmptyState>;
}
