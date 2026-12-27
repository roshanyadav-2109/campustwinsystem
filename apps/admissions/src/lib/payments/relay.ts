import "server-only";

// Admissions calls the gateway directly (CampusTwin and Finance go through the relay, src/core/payments/relay.ts). This file lets
// the gateway connectors copied from there stay word for word the same.
export const gwFetch = (url: string, init?: RequestInit) => fetch(url, init);
