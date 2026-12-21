"use client";

import { useEffect, useRef, useState } from "react";
import { SiteLink as Link } from "@/components/site/SiteLink";
import { TREATMENT_MENU, categoryGroups, procedureCount } from "@/lib/treatment-menu";

const chevron = <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 6 4.5 4 4.5-4" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>;

/**
 * Header "Treatments": the link still goes to /treatments; hovering it (or the chevron button)
 * opens a panel of specialities, each with a side list of procedures. A procedure opens the
 * enquiry form with that procedure filled in (data-open="enquire" + data-procedure).
 */
export function TreatmentsMenu({ current, onOpenChange }: { current?: "page" | "location"; onOpenChange?: (open: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const timer = useRef(0);
  const category = TREATMENT_MENU[active];

  useEffect(() => { onOpenChange?.(open); }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) return;
    document.querySelectorAll<HTMLDetailsElement>(".hdr .nav-drop[open]").forEach(d => { d.open = false; });
    const close = () => setOpen(false);
    const outside = (event: Event) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const inside = root.current?.contains(document.activeElement);
      setOpen(false);
      if (inside) toggle.current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", onKey);
    window.addEventListener("mt:close-menu", close);
    window.addEventListener("mt:locationchange", close);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("mt:close-menu", close);
      window.removeEventListener("mt:locationchange", close);
    };
  }, [open]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  // The wheel over the panel scrolls the list under the pointer and never the page behind it
  // (the home page's smooth wheel scrolling would otherwise take the event).
  useEffect(() => {
    const el = panel.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      event.preventDefault();
      event.stopPropagation();
      const list = (event.target as Element).closest<HTMLElement>(".mega-main, .mega-side");
      if (!list) return;
      const unit = event.deltaMode === 1 ? 36 : event.deltaMode === 2 ? list.clientHeight : 1;
      list.scrollTop += event.deltaY * unit;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const show = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setOpen(true), 70); };
  const hide = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setOpen(false), 220); };

  return (
    <div className="mega" ref={root} data-open={open ? "" : undefined}
      onPointerEnter={event => { if (event.pointerType === "mouse") show(); }}
      onPointerLeave={event => { if (event.pointerType === "mouse") hide(); }}>
      <Link className={`nav-item${current ? " current" : ""}`} href="/treatments" aria-current={current}
        onClick={() => setOpen(false)}>Treatments</Link>
      <button type="button" className="mega-toggle" ref={toggle} aria-expanded={open} aria-controls="treatments-menu"
        aria-label="Treatments by speciality" onClick={() => { window.clearTimeout(timer.current); setOpen(value => !value); }}>
        {chevron}
      </button>
      <div className="mega-panel" id="treatments-menu" ref={panel} data-no-smooth="" inert={!open} aria-hidden={!open}>
        <div className="mega-in">
          <div className="mega-side">
            <p className="mega-kicker">Specialities</p>
            <ul>
              {TREATMENT_MENU.map((c, i) => (
                <li key={c.id}>
                  <button type="button" className="mega-cat" aria-current={i === active ? "true" : undefined}
                    aria-controls="treatments-menu-list"
                    onPointerEnter={() => setActive(i)} onFocus={() => setActive(i)} onClick={() => setActive(i)}>
                    <span>{c.name}</span>
                    <small>{procedureCount(c)}</small>
                    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3.5 4.5 4.5L6 12.5" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
                  </button>
                </li>
              ))}
            </ul>
            <Link className="mega-all" href="/treatments" onClick={() => setOpen(false)}>
              View all treatments <span aria-hidden="true">→</span>
            </Link>
          </div>
          <div className="mega-main" id="treatments-menu-list" key={category.id}>
            <p className="mega-kicker">{procedureCount(category)} procedures</p>
            <h3>{category.name}</h3>
            {category.blurb && <p className="mega-blurb">{category.blurb}</p>}
            {categoryGroups(category).map(group => (
              <section key={group.name ?? category.id} className="mega-group">
                {group.name && <h4>{group.name}</h4>}
                <ul className="mega-procs">
                  {group.procedures.map(p => (
                    <li key={p}>
                      <button type="button" data-open="enquire" data-care={group.care} data-procedure={`${p} (${category.name})`}>
                        <span>{p}</span><i aria-hidden="true">↗</i>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            <p className="mega-note">Pick a procedure to ask our doctors about it. We reply within one working day.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Mobile menu: one expandable list per speciality. */
export function TreatmentsMobile({ prefetch }: { prefetch?: boolean }) {
  return (
    <div className="mobile-treat">
      <p className="mono">Treatments by speciality</p>
      {TREATMENT_MENU.map(c => (
        <details key={c.id}>
          <summary>{c.short}<small>{procedureCount(c)}</small></summary>
          {categoryGroups(c).map(group => (
            <div key={group.name ?? c.id}>
              {group.name && <p className="mobile-treat-group">{group.name}</p>}
              <ul>
                {group.procedures.map(p => (
                  <li key={p}><button type="button" data-open="enquire" data-care={group.care} data-procedure={`${p} (${c.name})`}>{p}</button></li>
                ))}
              </ul>
            </div>
          ))}
        </details>
      ))}
      <Link className="mobile-treat-all" href="/treatments" prefetch={prefetch ? null : false}
        onClick={() => window.dispatchEvent(new Event("mt:close-menu"))}>View all treatments<span aria-hidden="true">↗</span></Link>
    </div>
  );
}
