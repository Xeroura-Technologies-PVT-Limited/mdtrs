"use client";

import { useCallback, useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readRpc, usePortalRead } from "./workspace-data";
import access from "./access.module.css";
import workspace from "./workspace.module.css";
import styles from "./admin.module.css";

type Doctor = { user_id: string; full_name: string; email: string; patient_count: number };
type Patient = {
  user_id: string; full_name: string; email: string; country: string | null; has_intake: boolean; assigned: boolean;
};
const pageSize = 10;

function doctorLabel(doctor: Doctor) {
  return (doctor.full_name || doctor.email) + (doctor.full_name ? " · " + doctor.email : "");
}

export function AdminAssignments({ client }: { client: SupabaseClient }) {
  const [doctorId, setDoctorId] = useState("");
  const readDoctors = useCallback((signal: AbortSignal) =>
    readRpc<Doctor[]>(client, "admin_list_doctors", {}, signal), [client]);
  const { state, refresh } = usePortalRead(readDoctors);
  // Counts change locally after each assignment, so the open patient list stays mounted.
  const [added, setAdded] = useState<Record<string, number>>({});
  const doctors = (state.status === "ready" ? state.data ?? [] : [])
    .map(doctor => ({ ...doctor, patient_count: doctor.patient_count + (added[doctor.user_id] ?? 0) }));
  const selected = doctors.find(doctor => doctor.user_id === doctorId);

  return <section className={workspace.stack} aria-labelledby="assign-heading">
    <div className={styles.toolbar}>
      <div className={workspace.sectionHeader}>
        <h2 id="assign-heading">Assign patients</h2>
        <p>Choose a doctor, then assign the patients under their care. A doctor can read the intake and reports of their assigned patients only.</p>
      </div>
    </div>
    {state.status === "loading" && <p role="status">Loading doctors…</p>}
    {state.status === "error" && <div className={workspace.actions}>
      <p className={access.error} role="alert">We couldn’t load the doctors.</p>
      <button type="button" className="btn btn-ghost" onClick={() => { setAdded({}); refresh(); }}>Try again</button>
    </div>}
    {state.status === "ready" && !doctors.length && <p className={workspace.panel}>
      No approved doctors yet. Approve a doctor application first.
    </p>}
    {doctors.length > 0 && <div className={workspace.panel}>
      <div className="field">
        <label htmlFor="assign-doctor">Doctor</label>
        <select id="assign-doctor" value={doctorId} onChange={event => setDoctorId(event.target.value)}>
          <option value="">Select a doctor</option>
          {doctors.map(doctor => <option key={doctor.user_id} value={doctor.user_id}>
            {doctorLabel(doctor)} ({doctor.patient_count} {doctor.patient_count === 1 ? "patient" : "patients"})
          </option>)}
        </select>
      </div>
    </div>}
    {selected && <PatientPicker key={selected.user_id} client={client} doctor={selected} onChanged={assigned => setAdded(counts =>
      ({ ...counts, [selected.user_id]: (counts[selected.user_id] ?? 0) + (assigned ? 1 : -1) }))} />}
  </section>;
}

function PatientPicker({ client, doctor, onChanged }: { client: SupabaseClient; doctor: Doctor; onChanged: (assigned: boolean) => void }) {
  const [search, setSearch] = useState("");
  const [assignedOnly, setAssignedOnly] = useState(false);
  const [page, setPage] = useState(0);
  const [notice, setNotice] = useState("");
  const read = useCallback((signal: AbortSignal) => readRpc<Patient[]>(client, "admin_list_patients", {
    p_doctor_id: doctor.user_id, p_search: search, p_assigned_only: assignedOnly,
    p_limit: pageSize + 1, p_offset: page * pageSize,
  }, signal), [client, doctor.user_id, search, assignedOnly, page]);
  const { state, refresh } = usePortalRead(read);
  const rows = state.status === "ready" ? state.data ?? [] : [];
  const name = doctor.full_name || doctor.email;

  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearch(String(new FormData(event.currentTarget).get("search") ?? "").trim());
    setPage(0);
  }

  return <div className={workspace.panel} aria-labelledby="patients-for-doctor">
    <div className={workspace.sectionHeader}>
      <h3 className={styles.name} id="patients-for-doctor">Patients for {name}</h3>
      <p>{doctor.patient_count === 1 ? "1 patient assigned." : `${doctor.patient_count} patients assigned.`}</p>
    </div>
    <form className={styles.search} onSubmit={applySearch} role="search">
      <div className="field">
        <label htmlFor="patient-search">Search by name or email</label>
        <input id="patient-search" name="search" type="search" maxLength={200} defaultValue={search} />
      </div>
      <button type="submit" className="btn btn-ghost">Search</button>
    </form>
    <label className={styles.check}>
      <input type="checkbox" checked={assignedOnly} onChange={event => { setAssignedOnly(event.target.checked); setPage(0); }} />
      Show assigned patients only
    </label>
    {notice && <p className={access.notice} role="status">{notice}</p>}
    {state.status === "loading" && <p role="status">Loading patients…</p>}
    {state.status === "error" && <p className={access.error} role="alert">We couldn’t load the patients. Change the search or try again.</p>}
    {state.status === "ready" && !rows.length && <p className={workspace.empty}>
      {page ? "No more patients on this page." : search || assignedOnly ? "No patients match." : "No patient accounts yet."}
    </p>}
    {rows.length > 0 && <ul className={workspace.list}>{rows.slice(0, pageSize).map(row =>
      <PatientRow key={row.user_id} client={client} doctorId={doctor.user_id} row={row} onSaved={assigned => {
        const who = row.full_name || row.email;
        setNotice(assigned ? `${who} is now assigned to ${name}.` : `${who} was removed from ${name}.`);
        refresh();
        onChanged(assigned);
      }} />
    )}</ul>}
    {(page > 0 || rows.length > pageSize) && <nav className={workspace.actions} aria-label="Patients pagination">
      {page > 0 && <button type="button" className="btn btn-ghost" onClick={() => setPage(page - 1)}>Previous page</button>}
      {rows.length > pageSize && <button type="button" className="btn btn-ghost" onClick={() => setPage(page + 1)}>Next page</button>}
    </nav>}
  </div>;
}

function assignmentError(code: string) {
  if (code === "42501") return "Your account cannot change assignments.";
  if (code === "P0002") return "This account changed. Refresh the list.";
  if (code === "P0001") return "This account cannot be assigned as a patient.";
  return "We couldn’t save the change. Try again.";
}

function PatientRow({ client, doctorId, row, onSaved }: {
  client: SupabaseClient; doctorId: string; row: Patient; onSaved: (assigned: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function toggle() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const { error } = await client.rpc("admin_set_patient_assignment", {
        p_doctor_id: doctorId, p_patient_id: row.user_id, p_assigned: !row.assigned,
      });
      if (error) setError(assignmentError(error.code));
      else onSaved(!row.assigned);
    } catch {
      setError("We couldn’t save the change. Try again.");
    } finally {
      setBusy(false);
    }
  }
  const details = [row.email, row.country, row.has_intake ? null : "No intake saved yet"].filter(Boolean).join(" · ");
  return <li data-user-id={row.user_id} aria-busy={busy}>
    <div>
      <strong>{row.full_name || row.email}</strong>{row.assigned && <span className={styles.badge}>Assigned</span>}
      <span className={workspace.meta}>{details}</span>
      {error && <span className={access.error} role="alert">{error}</span>}
    </div>
    <button type="button" className={row.assigned ? "btn btn-ghost" : "btn btn-solid"} disabled={busy} onClick={toggle}
      aria-label={(row.assigned ? "Remove " : "Assign ") + (row.full_name || row.email)}>
      {busy ? "Saving…" : row.assigned ? "Remove" : "Assign"}
    </button>
  </li>;
}
