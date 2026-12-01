import type { Metadata } from "next";
import { AdminPortal } from "@/components/portal/AdminPortal";

export const metadata: Metadata = {
  title: "Doctor applications",
  description: "Review pending doctor registration requests.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  alternates: { canonical: "/admin" },
};

export default function AdminPage() {
  return <AdminPortal />;
}
