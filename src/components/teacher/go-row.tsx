"use client";
// A table row that opens a page: the whole row can be pressed; the round arrow at its end is the real link for the keyboard.
import { useNavigate } from "@/components/nav-progress";

export const onControl = (e: React.MouseEvent) => !!(e.target as Element).closest("a, button, input, select, textarea, label, dialog");

export function GoRow({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) {
  const navigate = useNavigate();
  return <tr data-row="" className={className} onClick={(e) => { if (!onControl(e) && !window.getSelection()?.toString()) navigate(href); }}>{children}</tr>;
}
