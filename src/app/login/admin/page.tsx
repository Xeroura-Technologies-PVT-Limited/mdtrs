import type { Metadata } from "next";
import { AdminPortal } from "@/components/portal/AdminPortal";

export const metadata: Metadata = {
  title: "Admin login",
  description: "Sign in to review Medtours doctor registration requests.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  alternates: { canonical: "/login/admin" },
};

export default function AdminLoginPage() {
  return <AdminPortal login />;
}
