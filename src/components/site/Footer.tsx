import { SiteLink as Link } from "@/components/site/SiteLink";
import { SITE, TREATMENTS } from "@/lib/site";
import { FooterPortalLinks } from "./SiteAccountLinks";
import { LogoMark } from "./Logo";

const Arrow = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h11m-4.5-4.5L15 10l-4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

export function Footer() {
  const year = new Date().getFullYear();
  const tel = `tel:${SITE.phone.replace(/[^+\d]/g, "")}`;
  return (
    <footer className="ft">
      <div className="wrap">
        <div className="ft-top">
          <div className="ft-brand">
            <p className="ft-intro">
              International medical travel to India, for guests and the companions who travel with them.
            </p>
            <div className="ft-actions">
              <button className="ft-btn ft-btn-gold" data-open="enquire" type="button">Get a treatment quote <Arrow /></button>
              <a className="ft-btn" href={SITE.whatsapp} target="_blank" rel="noopener noreferrer">WhatsApp us</a>
            </div>
          </div>

          <div className="ft-reach">
            <p className="ft-label">Speak to a coordinator</p>
            <a className="ft-big" href={tel}>{SITE.phone}</a>
            <a className="ft-mail" href={`mailto:${SITE.email}`}>{SITE.email}</a>
            <a className="ft-mail" href={`mailto:${SITE.supportEmail}`}>Support: {SITE.supportEmail}</a>
          </div>
        </div>

        <nav className="grid" aria-label="Footer">
          <div>
            <h4>Care</h4>
            <ul>
              {TREATMENTS.map((t) => (
                <li key={t.slug}>
                  <Link href={`/treatments/${t.slug}`}>{t.name}</Link>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h4>Your journey</h4>
            <ul>
              <li><Link href="/#journeys">For guests</Link></li>
              <li><Link href="/#journeys">For companions</Link></li>
              <li><Link href="/patient-journey">Care journey</Link></li>
              <li><Link href="/hospitals">Hospital network</Link></li>
              <li><Link href="/doctors">Doctors</Link></li>
            </ul>
          </div>
          <div>
            <h4>Your stay</h4>
            <ul>
              <li><Link href="/wellness">Wellness</Link></li>
              <li><Link href="/hospitality">Hospitality</Link></li>
              <li><Link href="/about">About us</Link></li>
              <li><Link href="/faq">Questions</Link></li>
              <li><Link href="/contact">Contact</Link></li>
            </ul>
          </div>
          <div>
            <h4>Portal</h4>
            <ul>
              <FooterPortalLinks />
            </ul>
          </div>
        </nav>

        {/* The full logo, large and centred, with the plane flying the heartbeat. */}
        <div className="ft-flight">
          <Link className="logo ft-logo" href="/">
            <LogoMark animated />
            <span>
              <b>medt<i className="logo-o">o</i>urs<span className="logo-tld">.in</span></b>
              <small>Your family is not left waiting.</small>
            </span>
            <span className="sr-only"> home</span>
          </Link>
        </div>

        <div className="base">
          <span>© {year} Medtoursin.com · <Link href="/privacy">Privacy</Link></span>
          <span>Medical information here is general and not a substitute for advice from your doctor.</span>
        </div>

        <a className="ft-built" href="https://xeroura.com" target="_blank" rel="noopener noreferrer">
          <span>Built by</span>
          <img src="/xeroura-mark.webp" alt="" width={221} height={120} loading="lazy" decoding="async" />
          <span>Xeroura</span>
        </a>
      </div>
    </footer>
  );
}
