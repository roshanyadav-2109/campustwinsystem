"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/icons";
import { topicFor } from "@/lib/help";

// The "?" in the top bar: opens the help for the page you are on (or the help list when there is none).
export function HelpLink() {
  const path = usePathname();
  const t = topicFor(path);
  return (
    <Link href={t ? `/help/${t.id}` : "/help"} title={t ? `Help: ${t.title}` : "Help"} aria-label={t ? `Help: ${t.title}` : "Help"}
      className="flex items-center rounded-md p-2 text-white hover:bg-white/15">
      <Icon name="info" size={18} />
    </Link>
  );
}
