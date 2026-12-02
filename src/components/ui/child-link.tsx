"use client";
import type { ComponentProps } from "react";
import Link from "@/components/ui/hover-link";
import { useChosenChild, withChild } from "@/lib/chosen-child";

// A link that opens the parent's chosen child (src/lib/chosen-child.ts).
// follow: only for a parent's own pages (staff who are also parents keep plain links in staff view)
export function ChildLink({ href, follow, ...props }: ComponentProps<typeof Link> & { href: string; follow: boolean }) {
  const child = useChosenChild();
  return <Link href={follow ? withChild(href, child) : href} {...props} />;
}
