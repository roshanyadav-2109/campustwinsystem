"use client";

// A page that failed to load (a database or network hiccup). Never the "no access" page: the person has access,
// the lookup just did not answer. Trying again normally works.
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-12 items-center bg-cx-bar px-4 text-white">
        <span className="text-[15px] font-semibold">Eternity</span>
        <span className="ml-2 text-[15px] text-white/70">Operations</span>
      </header>
      <main className="mx-auto mt-[12vh] w-full max-w-[460px] px-4">
        <h1 className="text-[22px] font-semibold text-cx-text">Couldn&apos;t load this page</h1>
        <p className="mt-2 text-[14px] leading-6 text-cx-text-2">Something did not answer in time. Nothing is lost. Please try again.</p>
        <button type="button" onClick={() => reset()} className="mt-5 inline-flex h-9 items-center rounded-md bg-cx-text px-4 text-[13.5px] font-medium text-white hover:opacity-90">Try again</button>
      </main>
    </div>
  );
}
