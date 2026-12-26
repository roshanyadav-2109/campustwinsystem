"use client";
import { usePathname } from "next/navigation";
import { SettingsTitle } from "@/components/settings-title";

// Files pages carry the Files title and tabs. The posts page is setup, so it looks like the other Settings pages.
export function FilesFrame({ children, page, titles }: { children: React.ReactNode; page: React.ReactNode; titles: Record<string, string> }) {
  const setup = usePathname().startsWith("/files/settings");
  return <div>{setup ? <SettingsTitle titles={titles} /> : children}{page}</div>;
}
