import type { Metadata } from "next";
import { PageHero } from "@/components/page/PageHero";
import { CtaBand } from "@/components/page/CtaBand";

export const metadata: Metadata = {
  title: "About us",
  description: "MedTours is a luxury medical value travel company in Hyderabad, founded by doctors. Care, crafted for you, from the first conversation to the journey home.",
  alternates: { canonical: "/about" },
};

const TEAM = [
  {
    name: "Dr Ravi Teja Buddha",
    role: "Founder and CEO",
    photo: "/team/ravi-teja-buddha.webp",
    width: 1024,
    height: 1024,
    position: "50% 18%",
    scale: 1,
    origin: "50% 20%",
    alt: "Dr Ravi Teja Buddha, founder and CEO of MedTours",
    detail: "Practicing Interventional Pulmonologist with specialisation in Critical care",
  },
  {
    name: "Dr Samantha Suryadevara",
    role: "Co-founder and Director of Healthcare Development",
    photo: "/team/samantha-suryadevara.webp",
    width: 768,
    height: 1024,
    position: "50% 10%",
    scale: 1.28,
    origin: "50% 26%",
    alt: "Dr Samantha Suryadevara, co-founder and Director of Healthcare Development",
    detail: "A fellow physician, shaping how clinical care is planned around each guest.",
  },
  {
    name: "Sravan Suryadevara",
    role: "Co-founder and Chief Technology and Operations Officer",
    photo: "/team/sravan-suryadevara.jpeg",
    width: 1080,
    height: 1440,
    position: "50% 28%",
    scale: 1,
    origin: "50% 28%",
    alt: "Sravan Suryadevara, co-founder and Chief Technology and Operations Officer",
    detail: "Brings a background in robotics, with a focus on technology, precision and seamless systems.",
  },
];

const OFFERS = [
  { t: "Medical and surgical care", p: "Access to experienced specialists and leading hospitals for a wide range of procedures and treatments." },
  { t: "Wellness", p: "Programmes designed to restore balance, health and vitality." },
  { t: "Rehabilitation", p: "Structured recovery support so you regain strength and independence with confidence." },
  { t: "Dental care", p: "Quality dental treatment delivered with comfort and convenience." },
  { t: "End-to-end concierge", p: "Medical coordination, appointments, travel, airport transfers, premium accommodation, and personal assistance throughout your stay." },
];

export default function AboutPage() {
  return (
    <>
      <PageHero
        crumbs={[{ href: "/about", label: "About us" }]}
        eyebrow="About Us"
        title={<>Care, crafted <em>for you.</em></>}
        lead="MedTours is a luxury medical value travel company based in Hyderabad, India, founded by doctors who believe that world-class treatment should come with world-class care, from the first conversation to the journey home."
      />

      <section className="band b-white pad">
        <div className="wrap about-copy">
          <p className="lead">
            We are a full-service medical concierge. Whether you are travelling for a surgical procedure, specialised medical treatment, wellness, rehabilitation, or dental care, we take care of every detail so you can focus on one thing: getting better.
          </p>
        </div>
      </section>

      <section className="band b-paper pad">
        <div className="wrap">
          <div className="about-copy">
            <p className="eyebrow gap">The founders</p>
            <h2>Founded by doctors, <em>built around patients</em></h2>
            <p className="lead">
              MedTours was founded by Dr Ravi Teja, a practising interventional pulmonologist in Hyderabad, together with Dr Samantha Suryadevara, a fellow physician, and Sravan Suryadevara, whose background in robotics brings a strong focus on technology, precision and seamless systems.
            </p>
            <p className="lead">
              As clinicians, we understand what patients go through: the uncertainty, the questions, and the need to trust the people guiding them. That understanding shapes everything we do. We help you choose the right specialists and hospitals, understand your treatment options in plain language, and feel supported at every step.
            </p>
          </div>
          <div className="about-team">
            {TEAM.map((person) => (
              <figure className="about-person" key={person.name} data-reveal="">
                <div className="about-person-photo">
                  <img
                    src={person.photo}
                    alt={person.alt}
                    width={person.width}
                    height={person.height}
                    loading="lazy"
                    style={{ objectPosition: person.position, transform: `scale(${person.scale})`, transformOrigin: person.origin }}
                  />
                </div>
                <figcaption>
                  <h3>{person.name}</h3>
                  <p className="about-role">{person.role}</p>
                  <p>{person.detail}</p>
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      </section>

      <section className="band b-white pad about-principles">
        <div className="wrap">
          <div className="top">
            <div>
              <p className="eyebrow gap">What we offer</p>
              <h2>What we <em>offer</em></h2>
            </div>
          </div>
          {OFFERS.map((item, i) => (
            <div className="prow" key={item.t} data-reveal="">
              <h3>{item.t}</h3>
              <p>{item.p}</p>
              <span className="ic mono">{String(i + 1).padStart(2, "0")}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="band b-peri pad">
        <div className="wrap about-copy">
          <p className="eyebrow gap">For those who travel with you</p>
          <h2>Thoughtful experiences for those who <em>travel with you</em></h2>
          <p className="lead">
            We know that a medical journey is rarely made alone. For the family members and companions who accompany our patients, we curate meaningful experiences that let them discover the richness of India while their loved one is cared for: heritage walks through historic neighbourhoods, art workshops with local artisans, and food walks that celebrate the region's celebrated cuisine.
          </p>
        </div>
      </section>

      <section className="band b-white pad">
        <div className="wrap about-copy about-promise">
          <p className="eyebrow gap">Our promise</p>
          <h2>Our <em>promise</em></h2>
          <p className="about-promise-line">Clinical excellence. Personal attention. Complete peace of mind.</p>
          <p className="lead">At MedTours, you are not just a patient. You are our guest.</p>
        </div>
      </section>

      <CtaBand />
    </>
  );
}
