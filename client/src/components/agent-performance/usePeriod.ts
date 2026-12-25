"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { parsePeriod, periodToParams, type Period } from "./helpers";

/** The period lives in the URL (?period=&from=&to=), next to any other params of the page. */
export function usePeriod(): [Period, (p: Period) => void] {
  const search = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const set = (p: Period) => {
    const sp = new URLSearchParams(search.toString());
    for (const k of ["period", "from", "to"]) sp.delete(k);
    periodToParams(p).forEach((v, k) => sp.set(k, v));
    router.replace(`${pathname}?${sp}`);
  };
  return [parsePeriod((k) => search.get(k)), set];
}
