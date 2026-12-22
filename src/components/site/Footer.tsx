import { SiteLink as Link } from "@/components/site/SiteLink";
import { SITE, TREATMENTS } from "@/lib/site";
import { FooterPortalLinks } from "./SiteAccountLinks";
import { LogoMark } from "./Logo";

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
          </div>

          <div className="ft-reach">
            <p className="ft-label">Speak to a coordinator</p>
            <a className="ft-big" href={tel}>{SITE.phone}</a>
            <a className="ft-mail" href={`mailto:${SITE.email}`}>{SITE.email}</a>
            <address className="ft-address">4th floor, Sreshta Marvel, Gachibowli - Miyapur Rd, P Janardhan Reddy Nagar, Gachibowli, Hyderabad, Telangana</address>
            <div className="ft-social" aria-label="Social media">
              <a href="https://www.facebook.com/profile.php?id=61595139606120" target="_blank" rel="noopener noreferrer" aria-label="Facebook">
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13.5 21v-8.2h2.8l.4-3.2h-3.2v-2c0-.9.3-1.5 1.6-1.5h1.7V3.2c-.3 0-1.3-.2-2.5-.2-2.5 0-4.2 1.5-4.2 4.3v2.3H7.3v3.2h2.8V21h3.4Z" /></svg>
              </a>
              <a href="https://www.instagram.com/medtours.in/" target="_blank" rel="noopener noreferrer" aria-label="Instagram">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" /></svg>
              </a>
            </div>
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
              <small>{SITE.tagline}.</small>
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
