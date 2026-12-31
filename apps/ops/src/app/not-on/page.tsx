import { btnPrimary } from "@/components/ui";

export const metadata = { title: "Not switched on" };

// A page our console has switched off for this institution (1181). With ?all=1 the whole product is off, so only signing out is left.
export default async function NotOn({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const all = (await searchParams).all === "1";
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[420px] flex-col items-center justify-center gap-5 px-5 text-center">
      <h1 className="text-[22px] font-semibold leading-7 text-cx-text">Not switched on for your institution</h1>
      {all
        // eslint-disable-next-line @next/next/no-html-link-for-pages
        ? <><a href="/org" className={btnPrimary}>Open another institution</a><form action="/auth/signout" method="post"><button className={btnPrimary}>Sign out</button></form></>
        // eslint-disable-next-line @next/next/no-html-link-for-pages
        : <a href="/home" className={btnPrimary}>Go to home</a>}
    </main>
  );
}
