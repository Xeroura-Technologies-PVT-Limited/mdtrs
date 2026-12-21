import type { Metadata } from "next";
import { SITE } from "@/lib/site";
import { PageHero } from "@/components/page/PageHero";

export const metadata: Metadata = {
  title: "Privacy notice",
  description: "How Medtours collects, uses and protects the personal and medical information you share with us.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <>
      <PageHero crumbs={[{ href: "/privacy", label: "Privacy" }]} eyebrow="Last updated December 2026" title="Privacy notice" />
      <section className="band b-white pad">
        <div className="wrap">
          <div className="prose">
            <p>
              This notice explains what information Medtours ({SITE.domain}) collects when you contact us or use the care portal, how we use it, and the choices you have.
              Because enquiries often include medical reports, we treat everything you share as confidential.
            </p>
            <h2>What we collect</h2>
            <ul>
              <li>Contact details: your name, country, phone or WhatsApp number and email address.</li>
              <li>The one-hour call time you choose, your time zone, and the Google Meet link created for that call.</li>
              <li>Health information you choose to share: a description of your condition and any medical reports you attach.</li>
              <li>If you apply for a doctor account, we collect the name on your medical registration, your licensing authority and your registration number.</li>
              <li>Travel details we need to arrange your visit, such as passport details for visa letters, collected only once you decide to go ahead.</li>
            </ul>
            <h2>How we use it</h2>
            <ul>
              <li>To schedule a call, create a Google Calendar event with a Google Meet link, and review your case.</li>
              <li>To prepare treatment options and an estimate.</li>
              <li>To share your reports with the hospitals and specialists we suggest, so they can advise on your treatment.</li>
              <li>To arrange visas, travel, accommodation and follow-up care that you ask us to arrange.</li>
              <li>To verify professional registration and decide whether to grant access to the doctor portal.</li>
            </ul>
            <p>We do not sell your information or use your medical details for marketing.</p>
            <h2>Your care portal</h2>
            <p>
              We use Supabase to manage sign-in and store the patient details and medical reports you save in the portal.
              You can update or delete your intake details, including your date of birth if you choose to provide it.
              Reports are managed separately. You can remove a report from the reports section of your portal.
              Medtours assigns doctors to patients so they can review those patients’ details and reports.
            </p>
            <p>We store doctor applications and their review status in Supabase. The applicant can see their own application status, and authorised administrators can review the registration details.</p>
            <h2>Who we share it with</h2>
            <p>
              Call bookings and attachments may be stored in Supabase, delivered to the care team by email through Resend, or both.
              The chosen time, your name and email, and a short case summary are also placed on the Medtours Google Calendar so the Google Meet invite can be sent.
              Your information is shared only with the hospitals, doctors and travel providers involved in your care, and with service providers who
              help us run this website and our email, each bound to keep it confidential.
            </p>
            <h2>How long we keep it</h2>
            <p>We keep enquiry records for as long as needed to provide and follow up on your care, and then delete them or ask you before keeping them longer.</p>
            <p>Your doctor application is linked to your portal account. Deleting the account also removes its application from the portal database.</p>
            <h2>Your choices</h2>
            <p>
              You can ask us at any time to see, correct or delete the information we hold about you, or to stop contacting you. Write to{" "}
              <b style={{ userSelect: "all" }}>{SITE.email}</b> or call <b style={{ userSelect: "all" }}>{SITE.phone}</b>.
            </p>
            <h2>Medical disclaimer</h2>
            <p>Information on this website is general and is not a substitute for advice from your own doctor.</p>
          </div>
        </div>
      </section>
    </>
  );
}
