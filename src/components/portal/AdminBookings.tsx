"use client";

import { useCallback, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { formatSlot, googleCalendarUrl } from "@/lib/booking.mjs";
import { readRpc, usePortalRead } from "./workspace-data";
import access from "./access.module.css";
import workspace from "./workspace.module.css";
import styles from "./admin.module.css";

type Booking = {
  id: string;
  received_at: string;
  role: "patient" | "attender";
  name: string;
  country: string;
  phone: string;
  email: string;
  care: string;
  message: string;
  slot_start: string;
  slot_end: string;
  visitor_timezone: string;
  meet_url: string;
  report_names: string[];
};
type Report = { filename?: string; name?: string; content?: string };
type When = "upcoming" | "past";
const pageSize = 8;

function reportLabel(report: Report, index: number) {
  return report.filename || report.name || `Report ${index + 1}`;
}

function downloadReport(report: Report, index: number) {
  if (!report.content) return;
  const bytes = Uint8Array.from(atob(report.content), char => char.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes]));
  const link = document.createElement("a");
  link.href = url;
  link.download = reportLabel(report, index);
  link.click();
  URL.revokeObjectURL(url);
}

export function AdminBookings({ client }: { client: SupabaseClient }) {
  const [when, setWhen] = useState<When>("upcoming");
  const [page, setPage] = useState(0);
  const read = useCallback((signal: AbortSignal) => readRpc<Booking[]>(client, "admin_list_call_bookings", {
    p_when: when, p_limit: pageSize + 1, p_offset: page * pageSize,
  }, signal), [client, when, page]);
  const { state, refresh } = usePortalRead(read);
  const rows = state.status === "ready" ? state.data ?? [] : [];

  return <section className={workspace.stack} aria-labelledby="bookings-heading">
    <div className={styles.toolbar}>
      <div className={workspace.sectionHeader}>
        <h2 id="bookings-heading">Scheduled calls</h2>
        <p>These are the one-hour calls booked from the website. Add a call to Google Calendar, and download any reports the guest attached.</p>
      </div>
      <button type="button" className="btn btn-ghost" disabled={state.status === "loading"} onClick={refresh}>Refresh bookings</button>
    </div>
    <div className={styles.filters} role="tablist" aria-label="Booking period">
      {(["upcoming", "past"] as const).map(value =>
        <button key={value} type="button" role="tab" aria-selected={when === value}
          className={when === value ? "btn btn-solid" : "btn btn-ghost"}
          onClick={() => { setWhen(value); setPage(0); }}>
          {value === "upcoming" ? "Upcoming" : "Past"}
        </button>
      )}
    </div>
    {state.status === "loading" && <p role="status">Loading bookings…</p>}
    {state.status === "error" && <p className={access.error} role="alert">We couldn’t load the bookings. Refresh the list to try again.</p>}
    {state.status === "ready" && !rows.length && <p className={workspace.panel}>
      {page ? "No more bookings on this page." : when === "upcoming" ? "No upcoming calls." : "No past calls."}
    </p>}
    {rows.length > 0 && <div className={styles.cards}>{rows.slice(0, pageSize).map(row =>
      <BookingCard key={row.id} client={client} row={row} />
    )}</div>}
    {(page > 0 || rows.length > pageSize) && <nav className={workspace.actions} aria-label="Bookings pagination">
      {page > 0 && <button type="button" className="btn btn-ghost" onClick={() => setPage(page - 1)}>Previous page</button>}
      {rows.length > pageSize && <button type="button" className="btn btn-ghost" onClick={() => setPage(page + 1)}>Next page</button>}
    </nav>}
  </section>;
}

function BookingCard({ client, row }: { client: SupabaseClient; row: Booking }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const titleId = "booking-" + row.id;
  const visitorZone = row.visitor_timezone && formatSlot(row.slot_start, row.visitor_timezone) !== formatSlot(row.slot_start)
    ? row.visitor_timezone : "";

  async function download(index: number) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const { data, error } = await client.rpc("admin_call_booking_reports", { p_id: row.id });
      if (error || !Array.isArray(data) || !data[index]) throw error ?? new Error("missing");
      downloadReport(data[index] as Report, index);
    } catch {
      setError("We couldn’t download that report. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return <article className={workspace.panel} aria-labelledby={titleId} data-booking-id={row.id} aria-busy={busy}>
    <header>
      <h3 className={styles.name} id={titleId}>{row.name}</h3>
      <p>{row.role === "attender" ? "Companion" : "Guest"} · {row.country}</p>
    </header>
    <dl className={workspace.details}>
      <div><dt>Call time</dt><dd>
        <time dateTime={row.slot_start}>{formatSlot(row.slot_start)}</time>
        {visitorZone && <><br />Guest time zone: {formatSlot(row.slot_start, visitorZone)}</>}
      </dd></div>
      <div><dt>Email</dt><dd><a href={"mailto:" + row.email}>{row.email}</a></dd></div>
      <div><dt>Phone or WhatsApp</dt><dd><a href={"tel:" + row.phone.replace(/[^\d+]/g, "")}>{row.phone}</a></dd></div>
      <div><dt>Care needed</dt><dd>{row.care || "Not sure yet"}</dd></div>
      <div><dt>Calendar</dt><dd>
        <a href={googleCalendarUrl({
          title: "Medtours call: " + row.name,
          start: row.slot_start,
          end: row.slot_end,
          details: [row.meet_url && "Google Meet: " + row.meet_url, row.email, row.phone, row.message].filter(Boolean).join("\n"),
          location: row.meet_url,
        })} target="_blank" rel="noreferrer">Add to Google Calendar</a>
      </dd></div>
      <div><dt>About the condition</dt><dd>{row.message || "No further details were added."}</dd></div>
      <div><dt>Reports</dt><dd>{row.report_names.length
        ? <ul className={styles.reports}>{row.report_names.map((name, index) =>
          <li key={name + index}>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => download(index)}>
              Download {name}
            </button>
          </li>)}</ul>
        : "No reports attached."}</dd></div>
    </dl>
    {error && <p className={access.error} role="alert">{error}</p>}
  </article>;
}
