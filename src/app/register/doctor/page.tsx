import type { Metadata } from "next";
import { PortalAccess } from "@/components/portal/PortalAccess";

export const metadata: Metadata = {
  title: "Doctor registration",
  description: "Submit your medical registration details for review and access to the Medtours doctor portal.",
  alternates: { canonical: "/register/doctor" },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function RegisterDoctorPage() {
  return <PortalAccess selectedRole={null} registration="doctor" />;
}
