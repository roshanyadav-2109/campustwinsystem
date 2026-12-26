import { requireItOrHead } from "@/lib/context";

// The pages under Settings are for the owner and Finance Heads; the IT coordinator (0973) opens the technical ones, and every
// other page checks the owner or Finance Head itself. The Settings list and "Currency and number format" are for everyone
// and stand outside this folder, in (own).
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  await requireItOrHead();
  return children;
}
