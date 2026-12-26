import Link from "next/link";
import { EmptyState } from "@/components/ui/empty";

export default function NotFound() {
  return <EmptyState art="not-found" title="Page not found" hint="Check the address or return to the console.">
    <Link href="/console">Go to the console</Link>
  </EmptyState>;
}
