import { requireItOrAdmin } from "@/lib/context";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  // HR admins and, for the technical pages, the IT coordinator (0974). Each other page checks HR admin itself.
  await requireItOrAdmin();
  return children;
}
