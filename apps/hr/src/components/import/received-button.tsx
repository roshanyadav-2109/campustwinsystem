"use client";
import { useState } from "react";
import { receivedRows } from "@/app/(app)/import-actions";
import { receivedCsv } from "@/lib/columns";
import { downloadCsv } from "@/lib/download";
import { btnQuiet } from "@/components/ui";

export function ReceivedButton({ job }: { job: number }) {
  const [note, setNote] = useState("");
  async function go() {
    const r = await receivedRows(job);
    if (!r.rows.length) { setNote("Nothing to download"); return; }
    downloadCsv(`received-${job}.csv`, receivedCsv(r.headings, r.rows));
  }
  return <button type="button" onClick={go} className={btnQuiet}>{note || "What we received"}</button>;
}
