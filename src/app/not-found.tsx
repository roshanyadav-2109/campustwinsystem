import Link from "next/link";
import { Illustration } from "@/components/ui/empty";

// Any address that does not match a page.
export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-white px-4 text-center">
      <Illustration name="not-found" size={160} className="mb-5" />
      <h1 className="text-[15px] font-semibold text-ink-900">Page not found</h1>
      <p className="mt-1 max-w-md text-[13px] text-ink-500">
        This address doesn&apos;t lead to a page in the portal. It may have been typed wrongly or moved.
      </p>
      <Link
        prefetch={false}
        href="/dashboard"
        className="mt-5 inline-flex h-10 items-center rounded-sm bg-[#c8102e] px-5 text-[14px] font-medium text-white hover:bg-[#a50d26]"
      >
        Go to the Dashboard
      </Link>
    </div>
  );
}
