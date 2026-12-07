"use client";
import { Btn } from "@/ui/parts";

export function PrintButton() {
  return <Btn kind="primary" onClick={() => window.print()}>Print or save as PDF</Btn>;
}
