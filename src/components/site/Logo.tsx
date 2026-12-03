const WING =
  "M110 68 Q152 64 196 24 Q178 76 110 84Z M110 89 Q148 88 184 58 Q166 100 110 104Z M110 109 Q140 110 170 90 Q154 122 110 121Z";
const SNAKE_A = "M124 124 Q72 126 70 142 Q70 156 100 160 Q132 164 132 180 Q130 194 100 198 Q82 200 82 210 Q84 220 100 224";
const SNAKE_B = "M76 124 Q128 126 130 142 Q130 156 100 160 Q68 164 68 180 Q70 194 100 198 Q118 200 118 210 Q116 220 100 224";

/** Winged caduceus: three-feather wings, staff and two woven serpents.
 *  Colours come from CSS variables so the header can switch them when the menu opens. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="-20 0 240 240" aria-hidden="true" className={className}>
      <defs>
        <clipPath id="mt-weave">
          <rect x="60" y="184" width="80" height="24" />
        </clipPath>
      </defs>
      <path className="ink" d={WING} />
      <path className="ink" d={WING} transform="translate(200 0) scale(-1 1)" />
      <rect className="ink" x="95" y="44" width="10" height="188" rx="5" />
      <g fill="none" strokeLinecap="round">
        <path className="cut" d={SNAKE_A} strokeWidth="18" />
        <path className="acc" d={SNAKE_A} strokeWidth="9" />
        <path className="cut" d={SNAKE_B} strokeWidth="18" />
        <path className="inks" d={SNAKE_B} strokeWidth="9" />
        <g clipPath="url(#mt-weave)">
          <path className="cut" d={SNAKE_A} strokeWidth="18" />
          <path className="acc" d={SNAKE_A} strokeWidth="9" />
        </g>
      </g>
      <circle className="accf" cx="100" cy="30" r="13" />
      <circle className="accf" cx="126" cy="124" r="8.5" />
      <circle className="ink" cx="74" cy="124" r="8.5" />
    </svg>
  );
}

export function LogoLockup() {
  return (
    <>
      <LogoMark />
      <span>
        <b>medt<i className="logo-o">o</i>urs</b>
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
        <path
          id="plane"
          d="M12 2c.8 0 1.2 1 1.2 2v5.5L21 14v2l-7.8-2.5v5l2.3 1.8V22L12 21l-3.5 1v-1.7l2.3-1.8v-5L3 16v-2l7.8-4.5V4c0-1 .4-2 1.2-2z"
        />
      </defs>
    </svg>
  );
}
