"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { SITE } from "@/lib/site";
import { usePortalSession } from "@/components/portal/PortalSession";
import { attachmentError, careOptions, maxAttachmentMiB, reportAccept } from "@/lib/enquiry.mjs";
import { CLINIC_TIMEZONE, formatSlot, googleCalendarUrl, groupSlotsByDate, slotEndIso, visitorMonthKey } from "@/lib/booking.mjs";
import { BookingCalendar } from "./BookingCalendar";

type Status = "idle" | "sending" | "sent" | "error";
type Slot = { start: string; end: string };

type EnquiryProps = {
  idPrefix?: string;
  defaultRole?: "patient" | "attender";
  defaultCare?: string;
  defaultMessage?: string;
  onDone?: () => void;
};

export function EnquiryForm(props: EnquiryProps) {
  const { user, role, name } = usePortalSession();
  // Wait for the first session before mounting editable fields. Resolving a
  // signed-in user would otherwise replace a partially filled guest form.
  if (user === undefined) return <p role="status">Opening the booking form…</p>;
  return <QuoteForm key={user?.id ?? "guest"} {...props}
    patientName={role === "patient" ? name : ""}
    patientEmail={role === "patient" ? user?.email : undefined} />;
}

function visitorTimeZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || CLINIC_TIMEZONE; }
  catch { return CLINIC_TIMEZONE; }
}

function QuoteForm({
  idPrefix = "f", defaultRole = "patient", defaultCare, defaultMessage, onDone, patientName, patientEmail,
}: EnquiryProps & { patientName: string; patientEmail?: string }) {
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [slotError, setSlotError] = useState<string | null>(null);
  const [date, setDate] = useState("");
  const [month, setMonth] = useState("");
  const [slotStart, setSlotStart] = useState("");
  const [booked, setBooked] = useState<{ meetUrl?: string; slotLabel?: string; slotStart?: string } | null>(null);
  const submission = useRef("");
  const timeZone = useMemo(() => visitorTimeZone(), []);
  const today = useMemo(() => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()), [timeZone]);
  const minMonth = useMemo(() => visitorMonthKey(new Date(), timeZone), [timeZone]);
  const id = (k: string) => `${idPrefix}-${k}`;
  const groups = useMemo(() => groupSlotsByDate(slots || [], timeZone) as { date: string; label: string; slots: Slot[] }[], [slots, timeZone]);
  const availableDates = useMemo(() => new Set(groups.map(group => group.date)), [groups]);
  const daySlots = groups.find(group => group.date === date)?.slots || [];

  useEffect(() => {
    if (!month) setMonth(minMonth);
  }, [month, minMonth]);

  useEffect(() => {
    if (!month) return;
    let cancelled = false;
    setSlots(null);
    setSlotError(null);
    (async () => {
      try {
        const params = new URLSearchParams({ month, timeZone });
        const res = await fetch("/api/booking/slots?" + params, { cache: "no-store" });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body.ok) throw new Error(body.error || "Call times are temporarily unavailable.");
        if (cancelled) return;
        const nextSlots = body.slots || [];
        const nextGroups = groupSlotsByDate(nextSlots, timeZone) as { date: string; label: string; slots: Slot[] }[];
        if (!nextGroups.length && month === minMonth) {
          const [year, mon] = month.split("-").map(Number);
          const next = new Date(Date.UTC(year, mon, 1));
          setMonth(`${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}`);
          return;
        }
        setSlots(nextSlots);
        setDate(current => nextGroups.some(group => group.date === current) ? current : (nextGroups[0]?.date || ""));
        setSlotStart("");
      } catch (err) {
        if (!cancelled) setSlotError(err instanceof Error ? err.message : "Call times are temporarily unavailable.");
      }
    })();
    return () => { cancelled = true; };
  }, [month, minMonth, timeZone]);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (status === "sending") return;
    const form = e.currentTarget;
    const data = new FormData(form);
    const miss: string[] = [];
    if (!String(data.get("name") || "").trim()) miss.push("your name");
    if (!String(data.get("country") || "").trim()) miss.push("your country");
    if (!String(data.get("phone") || "").trim()) miss.push("a phone number");
    if (!String(data.get("email") || "").trim()) miss.push("an email address");
    if (!slotStart) miss.push("a one-hour call time");
    if (miss.length) return setError(`Please add ${miss.join(", ")} so we can reach you.`);
    if (!data.get("consent")) return setError("Please tick the consent box so we can contact you.");
    const files = data.getAll("files").filter((file): file is File => typeof file !== "string" && Boolean(file.name || file.size));
    const fileError = attachmentError(files);
    if (fileError) return setError(fileError);
    setError(null);
    setStatus("sending");
    try {
      submission.current ||= Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, "0")).join("");
      const res = await fetch("/api/enquiry", { method: "POST", body: data, headers: { "Idempotency-Key": submission.current } });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok || (!body.saved && !body.delivered)) throw new Error(body.error || "We couldn't confirm your booking.");
      setBooked({
        meetUrl: body.meetUrl,
        slotLabel: body.slotLabel || formatSlot(slotStart, timeZone),
        slotStart: body.slotStart || slotStart,
      });
      setStatus("sent");
      form.reset();
    } catch (err) {
      setStatus("error");
      setError(
        `${err instanceof Error ? err.message : "We couldn't schedule your call."} You can also reach us on WhatsApp or by phone at ${SITE.phone}.`,
      );
    }
  }

  if (status === "sent") {
    return (
      <div className="ok" role="status">
        <div className="tick">
          <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
            <path d="M6 13l5 5 9-10" pathLength="1" fill="none" stroke="currentColor" strokeWidth="2" />
          </svg>
        </div>
        <h3>Thank you</h3>
        <p className="muted">
          Your call is booked{booked?.slotLabel ? ` for ${booked.slotLabel}` : ""}. A Google Meet invite is on its way to your email.
        </p>
        {booked?.slotStart && (
          <p><a href={googleCalendarUrl({
            title: "Medtours call",
            start: booked.slotStart,
            end: slotEndIso(booked.slotStart),
            details: booked.meetUrl ? "Google Meet: " + booked.meetUrl : "",
            location: booked.meetUrl || "",
          })} target="_blank" rel="noopener noreferrer">Add to Google Calendar</a></p>
        )}
        {onDone && (
          <button className="btn btn-ghost" type="button" onClick={onDone}>
            Close
          </button>
        )}
      </div>
    );
  }

  return (
    <form className="form" aria-busy={status === "sending"} onSubmit={onSubmit}>
      <fieldset className="field">
        <legend>I am</legend>
        <div className="seg">
          <label>
            <input type="radio" name="role" id={id("patient")} value="patient" defaultChecked={defaultRole === "patient"} /> The guest
          </label>
          <label>
            <input type="radio" name="role" id={id("attender")} value="attender" defaultChecked={defaultRole === "attender"} /> The companion
          </label>
        </div>
      </fieldset>
      <div className="two">
        <div className="field">
          <label htmlFor={id("name")}>Full name</label>
          <input id={id("name")} name="name" autoComplete="name" defaultValue={patientName} maxLength={120} required />
        </div>
        <div className="field">
          <label htmlFor={id("country")}>Country</label>
          <input id={id("country")} name="country" autoComplete="country-name" placeholder="e.g. Kenya" maxLength={80} required />
        </div>
      </div>
      <div className="two">
        <div className="field">
          <label htmlFor={id("phone")}>Phone or WhatsApp</label>
          <input id={id("phone")} name="phone" type="tel" autoComplete="tel" placeholder="+254 …" maxLength={40} required />
        </div>
        <div className="field">
          <label htmlFor={id("care")}>Care needed</label>
          <select id={id("care")} name="care" defaultValue={defaultCare && careOptions.includes(defaultCare) ? defaultCare : careOptions[0]}>
            {careOptions.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor={id("email")}>Email</label>
        <input id={id("email")} name="email" type="email" autoComplete="email" defaultValue={patientEmail} maxLength={160} required />
      </div>
      <fieldset className="field slots">
        <legend>Choose a one-hour call</legend>
        <p className="muted slot-zone">Times are shown in {timeZone.replace(/_/g, " ")}. Clinic hours are 09:00 to 21:00 India time, every day.</p>
        {slotError && <p className="err" role="alert">{slotError}</p>}
        {month && (
          <>
            <label htmlFor={id("date")}>Date</label>
            <BookingCalendar id={id("date")} month={month} minMonth={minMonth} selectedDate={date} availableDates={availableDates}
              timeZone={timeZone} today={today} ready={Boolean(slots)}
              onMonthChange={next => { setMonth(next); setDate(""); setSlotStart(""); }}
              onSelectDate={next => { setDate(next); setSlotStart(""); }} />
          </>
        )}
        {!slots && !slotError && <p role="status">Loading available times…</p>}
        {slots && !groups.length && <p role="status">No call times are open this month. Choose another month, or WhatsApp us and we will arrange a time.</p>}
        {daySlots.length > 0 && (
          <div className="slot-grid" role="listbox" aria-label="Available one-hour times">
            {daySlots.map(slot => (
              <button key={slot.start} type="button" className={slot.start === slotStart ? "slot is-selected" : "slot"}
                aria-pressed={slot.start === slotStart} onClick={() => setSlotStart(slot.start)}>
                {new Intl.DateTimeFormat("en-GB", { timeZone, hour: "numeric", minute: "2-digit", hourCycle: "h23" }).format(new Date(slot.start))}
              </button>
            ))}
          </div>
        )}
        <input type="hidden" name="slotStart" value={slotStart} />
        <input type="hidden" name="timezone" value={timeZone} />
      </fieldset>
      <div className="field">
        <label htmlFor={id("msg")}>About the condition</label>
        <textarea id={id("msg")} name="message" rows={3} maxLength={4000} defaultValue={defaultMessage} placeholder="Diagnosis, current treatment, when you hope to travel" />
      </div>
      <div className="field">
        <label htmlFor={id("files")}>Medical reports (optional, up to 5 files and {maxAttachmentMiB} MiB total)</label>
        <input id={id("files")} name="files" type="file" multiple accept={reportAccept} />
      </div>
      <label className="consent">
        <input type="checkbox" name="consent" value="yes" required /> I agree that Medtours may contact me about this call, send a Google Meet invite, and keep my details securely, as described in the privacy notice.
      </label>
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      <button className="btn btn-solid" type="submit" style={{ justifyContent: "center" }} disabled={status === "sending" || !slots?.length}>
        {status === "sending" ? "Scheduling…" : "Schedule a call"}
      </button>
    </form>
  );
}
