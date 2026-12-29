"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Dots } from "@/components/auth/dots";
import { CampusRide } from "@/components/operations/ride";

const WAIT = 2000;

export function GoingToOperations({ href }: { href: string }) {
  const path = usePathname();
  const params = useSearchParams();
  const opened = params.has("opened"); // in the address, so Back and Reload do not open it again
  const query = params.toString();

  useEffect(() => {
    if (opened) return;
    const t = setTimeout(() => {
      window.history.replaceState(null, "", `${path}?${query ? `${query}&` : ""}opened=1`);
      const tab = window.open(href, "_blank");
      if (tab) tab.opener = null;
      else window.location.assign(href); // the browser allows no new tab: go there in this one
    }, WAIT);
    return () => clearTimeout(t);
  }, [opened, href, path, query]);

  return (
    <div className="go-ops">
      <CampusRide still={opened} />
      <h1>{opened ? "Operations is open in a new tab" : "Opening Operations"}</h1>
      {opened
        ? <a href={href} target="_blank" rel="noopener" className="go-ops-btn">Open again</a>
        : <div role="status" aria-label="Opening"><Dots /></div>}
    </div>
  );
}
