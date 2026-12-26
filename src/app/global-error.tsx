"use client";
import "./globals.css";
import { EmptyState } from "@/components/ui/empty";

export default function GlobalError() {
  return (
    <html lang="en"><body>
      <main className="grid min-h-dvh place-items-center">
        <EmptyState art="error" title="Something went wrong" hint="Reload the page to try again.">
          <button onClick={() => window.location.reload()}>Reload</button>
        </EmptyState>
      </main>
    </body></html>
  );
}
