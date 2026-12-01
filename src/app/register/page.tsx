import type { Metadata } from "next";
import { PortalAccess } from "@/components/portal/PortalAccess";

export const metadata: Metadata = {
  title: "Create an account",
  description: "Create your Medtours account to complete your patient intake and share medical reports with your assigned doctor.",
  alternates: { canonical: "/register" },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function RegisterPage() {
  return <PortalAccess selectedRole={null} registration="patient" />;
}
