import type { Metadata } from "next";
import { SITE } from "@/lib/site";
import { SiteLink } from "@/components/site/SiteLink";
import { ContactPortalCard } from "@/components/site/SiteAccountLinks";
import { PageHero } from "@/components/page/PageHero";
import { EnquiryForm } from "@/components/site/EnquiryForm";

export const metadata: Metadata = {
  title: "Contact",
  description: "Schedule a one-hour call with the Medtours team, send your reports, or reach us on WhatsApp.",
  alternates: { canonical: "/contact" },
};

export default function ContactPage() {
  return (
    <>
      <PageHero
        crumbs={[{ href: "/contact", label: "Contact" }]}
        eyebrow="Talk to us"
        title={<>Start with <em>your</em> reports</>}
        lead="Choose a one-hour call, tell us what you need and attach any reports you have. A coordinator joins you on Google Meet, and a doctor reviews your reports."
        photo={{ src: "/editorial/share-reports.webp", srcSet: "/editorial/share-reports-768.webp 768w, /editorial/share-reports.webp 1536w", width: 1536, height: 1024, alt: "Hands holding scan reports beside a laptop, ready to send them." }}
      ><SiteLink className="btn btn-ghost" href="#contact-form">Write to the team <span aria-hidden="true">↓</span></SiteLink></PageHero>
      <section className="band b-white pad">
        <div className="wrap contact-grid">
          <div className="contact-ways">
            <ContactPortalCard />
            <div className="way" data-reveal="">
              <span className="mono">Call or WhatsApp</span>
              <b style={{ userSelect: "all" }}>{SITE.phone}</b>
              <div className="way-links">
                <a href={SITE.whatsapp} target="_blank" rel="noopener noreferrer">Open WhatsApp</a>
                <a href={SITE.phoneHref}>Call</a>
              </div>
            </div>
            <div className="way" data-reveal="">
              <span className="mono">General enquiries</span>
              <b style={{ userSelect: "all" }}>{SITE.email}</b>
              <div className="way-links">
                <a href={`mailto:${SITE.email}`}>Write an email</a>
              </div>
            </div>
            <div className="way" data-reveal="">
              <span className="mono">Support</span>
              <b style={{ userSelect: "all" }}>{SITE.supportEmail}</b>
              <div className="way-links">
                <a href={`mailto:${SITE.supportEmail}`}>Email support</a>
              </div>
            </div>
            <div className="way" data-reveal="">
              <span className="mono">What happens next</span>
              <ol className="next-steps">
                <li>A doctor reviews your reports.</li>
                <li>You receive hospital options and an itemised estimate.</li>
                <li>You can speak with the specialist by video before deciding.</li>
              </ol>
            </div>
          </div>
          <div className="form-card" id="contact-form" tabIndex={-1} data-reveal="">
            <p className="eyebrow" style={{ marginBottom: 12 }}>Schedule a call</p>
            <h2 className="form-title">Book a one-hour call</h2>
            <EnquiryForm idPrefix="c" />
          </div>
        </div>
      </section>
    </>
  );
}
