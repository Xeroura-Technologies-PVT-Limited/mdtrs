import { useId } from "react";

const BEAT = "M8 100H61L75 70L93 136L111 48L126 100H154";
/* A chunky plane flying right, drawn around (0,0) so it stays legible at header size. */
const PLANE =
  "M-21 -3H13Q21 -3 23 0Q21 3 13 3H-21Z M1 -2.5L-9 -18H-3L11 -2.5Z M1 2.5L-9 18H-3L11 2.5Z M-14 -2.5L-21 -10H-16.5L-8 -2.5Z M-14 2.5L-21 10H-16.5L-8 2.5Z";
const PLANE_AT = "translate(172 100)";

/* The plane's route: the heartbeat, continued to where the plane rests. */
const FLIGHT = "M8 100H61L75 70L93 136L111 48L126 100H172";

/** Heartbeat globe: a globe whose heartbeat line runs out of the circle and becomes a plane.
 *  inks = globe ring and meridian, acc = heartbeat line, accf = plane.
 *  The mask opens a small gap in the globe wherever the line or plane crosses it.
 *  animated: the plane flies the heartbeat, drawing the line behind it, then the line
 *  clears and the flight starts again (see .mt-fly in brand-outfit.css). */
export function LogoMark({ className, animated = false }: { className?: string; animated?: boolean }) {
  // Unique per copy: a mask id shared with a hidden copy (e.g. the closed mobile menu) would not paint.
  const gap = `mt-gap-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const route = { offsetPath: `path("${FLIGHT}")` };
  const line = ({ className: cls, ...props }: React.SVGProps<SVGPathElement>) =>
    animated
      ? <path d={FLIGHT} pathLength={1} className={cls ? `mt-fly-line ${cls}` : "mt-fly-line"} {...props} />
      : <path d={BEAT} className={cls} {...props} />;
  const plane = (props: React.SVGProps<SVGPathElement>) =>
    animated
      ? <g className="mt-fly-plane" style={route}><path d={PLANE} {...props} /></g>
      : <path d={PLANE} transform={PLANE_AT} {...props} />;
  return (
    <svg viewBox="0 0 200 200" aria-hidden="true" className={[className, animated && "mt-fly"].filter(Boolean).join(" ") || undefined}>
      <defs>
        <mask id={gap} maskUnits="userSpaceOnUse" x="0" y="0" width="200" height="200">
          <rect width="200" height="200" fill="#fff" />
          {line({ fill: "none", stroke: "#000", strokeWidth: 23, strokeLinecap: "round", strokeLinejoin: "round" })}
          {plane({ fill: "#000", stroke: "#000", strokeWidth: 7, strokeLinejoin: "round" })}
        </mask>
      </defs>
      <g fill="none" mask={`url(#${gap})`}>
        <ellipse className="inks" cx="100" cy="100" rx="33" ry="62" strokeWidth="6" opacity=".5" />
        <circle className="inks" cx="100" cy="100" r="72" strokeWidth="13" />
      </g>
      {line({ className: "acc", fill: "none", strokeWidth: 12, strokeLinecap: "round", strokeLinejoin: "round" })}
      {plane({ className: "accf" })}
    </svg>
  );
}

export function LogoLockup({ animated = false }: { animated?: boolean }) {
  return (
    <>
      <LogoMark animated={animated} />
      <span>
        <b>medt<i className="logo-o">o</i>urs<span className="logo-tld">.in</span></b>
        <small>Your family is not left waiting.</small>
      </span>
    </>
  );
}

/** Shared SVG symbols. Rendered once in the root layout. */
export function SvgDefs() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      <defs>
        {/* Clean outline text: Outfit's variable glyphs are built from overlapping parts, so a
            text-stroke draws every inner seam. This traces only the outer edge of the filled letters. */}
        <filter id="mt-outline" x="-5%" y="-5%" width="110%" height="110%">
          <feMorphology in="SourceAlpha" operator="erode" radius="1.2" result="inner" />
          <feComposite in="SourceGraphic" in2="inner" operator="out" />
        </filter>
        <path
          id="plane"
          d="M12 2c.8 0 1.2 1 1.2 2v5.5L21 14v2l-7.8-2.5v5l2.3 1.8V22L12 21l-3.5 1v-1.7l2.3-1.8v-5L3 16v-2l7.8-4.5V4c0-1 .4-2 1.2-2z"
        />
      </defs>
    </svg>
  );
}
