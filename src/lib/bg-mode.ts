// Page background trial (owner, 16 Dec 2026): shared by the root layout (server) and the switch (client).
// Kept out of the "use client" file so the layout gets the real string, not a client reference.
export const BG_KEY = "ct-bg";
export const BG_MODES = ["white", "cool", "current"] as const;
export type BgMode = (typeof BG_MODES)[number];
export const BG_DEFAULT: BgMode = "white";

/** Runs in <head> before the first paint: applies the saved choice, so the page never flashes the default. */
export const BG_SCRIPT = `(function(){try{var v=localStorage.getItem("${BG_KEY}");if(v==="white"||v==="cool"||v==="current")document.documentElement.setAttribute("data-ct-bg",v)}catch(e){}})()`;
