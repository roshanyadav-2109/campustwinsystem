"use client";

// A page that failed to load (a database or network hiccup). Never the "no access" page: the person has access,
// the lookup just did not answer. Trying again normally works.
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-16 items-center gap-2.5 px-4 sm:px-6">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/eternity-wordmark.webp" alt="Eternity" width={77} height={19} className="block h-[19px] w-auto" />
        <span className="text-[14px] text-cx-muted">Operations</span>
      </header>
      <main className="mx-auto mt-[12vh] w-full max-w-[460px] px-4">
        <h1 className="text-[22px] font-semibold text-cx-text">Couldn&apos;t load this page</h1>
        <p className="mt-2 text-[14px] leading-6 text-cx-text-2">Something did not answer in time. Nothing is lost. Try again.</p>
        <button type="button" onClick={() => reset()} className="mt-5 inline-flex h-9 items-center rounded-[10px] bg-cx-accent px-4 text-[13.5px] font-medium text-white hover:bg-cx-accent-deep">Try again</button>
      </main>
    </div>
  );
}
