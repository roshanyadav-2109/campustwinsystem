"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { testGatewayConnection } from "@/app/dashboard/settings/payments/actions";

// "Test connection" for one gateway (reads one order at the provider; changes nothing).
export function GatewayTest({ id }: { id: number }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <Button size="sm" variant="subtle" disabled={pending}
        onClick={() => start(async () => { const r = await testGatewayConnection(id); setMsg(r.ok ? { ok: true, text: r.message ?? "Connected." } : { ok: false, text: r.error }); })}>
        {pending ? "Testing" : "Test connection"}
      </Button>
      {msg && <span role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-[12px] text-up" : "text-[12px] text-down"}>{msg.text}</span>}
    </span>
  );
}
