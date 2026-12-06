"use client";

import { usePathname } from "next/navigation";

/** Login, register and the portal chooser are one-screen pages: never render the footer there,
 *  not even for a frame while the account form is still loading. */
const authRoute = /^\/(login|register)(\/|$)|^\/portal\/?$/;

export function FooterGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return authRoute.test(pathname) ? null : children;
}
