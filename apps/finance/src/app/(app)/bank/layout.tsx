import { bankCtx } from "@/lib/bank/ctx";

export default async function BankLayout({ children }: { children: React.ReactNode }) {
  await bankCtx("link");
  return children;
}
