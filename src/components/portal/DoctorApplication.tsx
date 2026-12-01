"use client";

import { useCallback, useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SiteLink } from "@/components/site/SiteLink";
import { maxAccountNameLength } from "@/lib/portal-identity";
import { usePortalRead } from "./workspace-data";
import { usePortalSession } from "./PortalSession";
import styles from "./access.module.css";

export function LicenseFields() {
  return <>
    <div className="field">
      <label htmlFor="licensing-authority">Medical licensing authority</label>
      <input id="licensing-authority" name="licensing_authority" maxLength={200} required />
    </div>
    <div className="field">
      <label htmlFor="registration-number">Medical registration number</label>
      <input id="registration-number" name="registration_number" maxLength={100} required />
    </div>
  </>;
}

export function readLicense(fields: FormData) {
  const licensing_authority = String(fields.get("licensing_authority") ?? "").trim();
  const registration_number = String(fields.get("registration_number") ?? "").trim();
  if (!licensing_authority || !registration_number) throw new Error("Enter your medical licensing authority and registration number.");
  return { licensing_authority, registration_number };
}

export function DoctorApplication({ client, userId, email, name }: {
  client: SupabaseClient; userId: string; email?: string; name: string;
}) {
  const read = useCallback((signal: AbortSignal) => client.from("doctor_registration_requests")
    .select("status,review_note").eq("user_id", userId).abortSignal(signal)
    .maybeSingle<{ status: "pending" | "approved" | "declined"; review_note: string | null }>(), [client, userId]);
  const { state, refresh } = usePortalRead(read);
  const { refreshRole } = usePortalSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const fields = new FormData(event.currentTarget);
      const fullName = String(fields.get("fullName") ?? "").trim();
      if (!fullName) throw new Error("Enter the name on your medical registration.");
      const license = readLicense(fields);
      const result = await client.rpc("submit_doctor_registration", {
        p_full_name: fullName, p_licensing_authority: license.licensing_authority, p_registration_number: license.registration_number,
      });
      if (result.error) throw new Error("Your application could not be saved. Check your connection and try again.");
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Your application could not be saved. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return <section className={styles.card} aria-labelledby="application-title">
    <h1 id="application-title">Doctor registration</h1>
    {state.status === "loading" && <p role="status">Checking your registration…</p>}
    {state.status === "error" && <>
      <p role="alert">We couldn’t load your registration status.</p>
      <button type="button" className="btn btn-ghost" onClick={refresh}>Try again</button>
    </>}
    {state.status === "ready" && state.data?.status === "approved" && <>
      <p role="status">Your doctor registration has been approved.</p>
      <SiteLink href="/portal/doctor" className="btn btn-solid" onClick={refreshRole}>Open doctor portal</SiteLink>
    </>}
    {state.status === "ready" && state.data?.status === "pending" && <>
      <h2>Application under review</h2>
      <p role="status">Your application is waiting for a Medtours administrator to verify your medical registration. You can check the decision here.</p>
      <button type="button" className="btn btn-ghost" onClick={refresh}>Refresh status</button>
    </>}
    {state.status === "ready" && (!state.data || state.data.status === "declined") && <>
      {state.data?.status === "declined" ? <>
        <h2>Registration declined</h2>
        <p role="status">{state.data.review_note}</p>
        <p>Submit your corrected registration details for a new review.</p>
      </> : <p>Apply with your existing account{email && <> at <strong>{email}</strong></>}. Enter the details on your medical registration for a Medtours administrator to verify.</p>}
      <form className={styles.form} onSubmit={submit} aria-busy={busy}>
        <fieldset disabled={busy}>
          <div className="field"><label htmlFor="applicant-name">Full name</label>
            <input id="applicant-name" name="fullName" autoComplete="name" defaultValue={name} maxLength={maxAccountNameLength} required />
          </div>
          <LicenseFields />
          <button className="btn btn-solid" type="submit">{busy ? "Submitting…" : "Submit application"}</button>
        </fieldset>
        {error && <p className={styles.error} role="alert">{error}</p>}
      </form>
    </>}
    <SiteLink href="/portal/patient" className={styles.changeLogin}>Continue to patient portal</SiteLink>
  </section>;
}
