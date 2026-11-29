// The runtime's own fetch, not the copy Next.js wraps for its data cache and tracing. Database calls are never
// cached by Next here (each page is built per request), so the wrapper only costs CPU on every query; the free
// Workers plan allows 10 ms a request. Resolved at call time, after Next.js has installed its wrapper.
type WrappedFetch = typeof fetch & { _nextOriginalFetch?: typeof fetch };
export const rawFetch: typeof fetch = (input, init) => {
  const f = globalThis.fetch as WrappedFetch;
  return (f._nextOriginalFetch ?? f)(input, init);
};
