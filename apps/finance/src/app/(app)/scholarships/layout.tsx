import { scholarCtx } from "@/lib/scholarships";

export default async function ScholarshipsLayout({ children }: { children: React.ReactNode }) {
  await scholarCtx("all");
  return children;
}
