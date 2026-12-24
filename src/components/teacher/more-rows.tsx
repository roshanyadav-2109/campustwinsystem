"use client";
import { Children, useState } from "react";
import { Btn } from "@/ui/parts";

// The body of a long table: the first rows, and the rest on Show more.
export function MoreRows({ children, cols, first = 8 }: { children: React.ReactNode; cols: number; first?: number }) {
  const [all, setAll] = useState(false);
  const rows = Children.toArray(children);
  return (
    <tbody>
      {all ? rows : rows.slice(0, first)}
      {!all && rows.length > first && <tr><td colSpan={cols}><Btn size={28} onClick={() => setAll(true)}>{`Show all ${rows.length}`}</Btn></td></tr>}
    </tbody>
  );
}
