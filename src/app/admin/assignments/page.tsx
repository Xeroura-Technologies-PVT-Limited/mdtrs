import type { Metadata } from "next";
import { AdminPortal } from "@/components/portal/AdminPortal";

export const metadata: Metadata = {
  title: "Assign patients",
  description: "Assign patients to approved Medtours doctors.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  alternates: { canonical: "/admin/assignments" },
};

export default function AdminAssignmentsPage() {
  return <AdminPortal section="assignments" />;
}
