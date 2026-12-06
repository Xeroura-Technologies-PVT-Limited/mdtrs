"use client";

import { Suspense, useEffect, useLayoutEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { navigationEvent } from "./SiteLink";

const pageKey = (url: URL) => url.pathname + url.search;

function locationChanged() {
  window.dispatchEvent(new Event("mt:locationchange"));
}

/**
 * Announces location changes (mt:locationchange) so the header menus and the enquiry sheet can
 * close. The old travel card that briefly covered part of the page between routes is removed.
 */
function RouteEvents() {
  const pathname = usePathname();
  const search = useSearchParams();
  const committed = useRef<URL | null>(null);

  useLayoutEffect(() => {
    const url = new URL(location.href);
    const previous = committed.current;
    committed.current = url;
    if (!previous || pageKey(previous) === pageKey(url)) return;
    locationChanged();
  }, [pathname, search]);

  useEffect(() => {
    function navigate(event: Event) {
      const from = new URL(location.href);
      const to = new URL((event as CustomEvent<string>).detail, document.baseURI);
      // Next can move to a fragment without changing pathname or search.
      if (to.origin === from.origin && pageKey(from) === pageKey(to)) locationChanged();
    }
    window.addEventListener(navigationEvent, navigate);
    window.addEventListener("hashchange", locationChanged);
    return () => {
      window.removeEventListener(navigationEvent, navigate);
      window.removeEventListener("hashchange", locationChanged);
    };
  }, []);

  return null;
}

export function NavigationMotion() {
  return <Suspense fallback={null}><RouteEvents /></Suspense>;
}
