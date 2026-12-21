import type { Metadata } from "next";
import { AdminPortal } from "@/components/portal/AdminPortal";

export const metadata: Metadata = {
  title: "Bookings",
  description: "Review scheduled Medtours calls.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  alternates: { canonical: "/admin/bookings" },
};

export default function AdminBookingsPage() {
  return <AdminPortal section="bookings" />;
}
