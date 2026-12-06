"use client";

import { useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SiteLink } from "@/components/site/SiteLink";
import { carePhotos } from "@/lib/care-photos";
import { maxAccountNameLength } from "@/lib/portal-identity";
import { loginDestination } from "@/lib/portal-routes";
import { portalLogins, type PortalRole } from "@/lib/portal-roles";
import { LicenseFields, readLicense } from "./DoctorApplication";
import styles from "./access.module.css";

type Mode = "signin" | "signup" | "reset";

const actions = { signin: "Sign in", signup: "Create account", reset: "Send reset link" };

type EntryProps = { client: SupabaseClient | null; linkError: boolean };

function confirmationRedirect(role: PortalRole) {
  return new URL(role === "doctor" ? "/register/doctor" : "/portal", window.location.origin).href;
}

function localInboxUrl() {
  const inbox = process.env.NEXT_PUBLIC_LOCAL_MAILPIT_URL;
  const api = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const loopback = ["localhost", "127.0.0.1", "[::1]"];
  if (!inbox || !api || !loopback.includes(window.location.hostname)) return null;
  try {
    const url = new URL(inbox);
    if (!loopback.includes(new URL(api).hostname) || !loopback.includes(url.hostname)
      || !["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function ConfirmationHelp({ client, email, role }: { client: SupabaseClient; email: string; role: PortalRole }) {
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const inbox = localInboxUrl();

  async function resend() {
    if (sending) return;
    setSending(true);
    setMessage("");
    setError("");
    try {
      const { error } = await client.auth.resend({ type: "signup", email, options: { emailRedirectTo: confirmationRedirect(role) } });
      if (error?.status === 429 || error?.code === "over_email_send_rate_limit") {
        setError("Please wait before requesting another email. You can use the latest confirmation link in your inbox.");
      } else if (error) {
        throw error;
      } else {
        setMessage("If this account still needs confirmation, use the link in the latest email.");
      }
    } catch {
      setError("We couldn’t request another confirmation email. Please try again.");
    } finally {
      setSending(false);
    }
  }

  return <div>
    {inbox && <p>Confirmation emails for this local site go to <a href={inbox} target="_blank" rel="noreferrer">the Mailpit inbox</a>.</p>}
    <div className={styles.links}>
      <button type="button" disabled={sending} onClick={resend}>{sending ? "Requesting email…" : "Resend confirmation email"}</button>
    </div>
    {message && <p role="status">{message}</p>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
  </div>;
}

export function AccountForm({ client, role, registration, linkError }: EntryProps & { role: PortalRole | null; registration: boolean }) {
  const photo = role === "doctor" ? carePhotos.video : registration ? carePhotos.reports : carePhotos.medical;
  const heading = role === "doctor" ? (registration ? "Doctor registration" : "Doctor login")
    : registration ? "Create an account" : role === "patient" ? "Patient login" : "Care portal";
  return (
    <div className={styles.access} data-auth-page="">
      <div className={styles.intro} data-role={role}>
        <img {...photo} alt="" sizes="(max-width: 760px) 94vw, (min-width: 1300px) 600px, 49vw" />
        <h1>{heading}</h1>
        {role === "patient" && <p>Share your intake details and medical reports with your assigned doctor.</p>}
        {role === "doctor" && <p>{registration ? "A Medtours administrator verifies your medical registration before granting access to the doctor portal." : "Review intake details and medical reports for your assigned patients."}</p>}
      </div>
      {role ? <CredentialsForm key={registration ? "register" : role} role={role} registration={registration} client={client} linkError={linkError} />
        : <section className={styles.card} aria-labelledby="login-type-heading">
            <h2 id="login-type-heading">Choose your login</h2>
            {linkError && <p role="alert" className={styles.error}>This email link could not be opened. Choose your login to sign in or request a new link.</p>}
            <div className={styles.choices}>
              {portalLogins.map(login => <SiteLink key={login.role} href={login.href} className="btn btn-ghost">{login.label}</SiteLink>)}
            </div>
            <div className={styles.links}><SiteLink href="/register">Patient registration</SiteLink><SiteLink href="/register/doctor">Doctor registration</SiteLink></div>
          </section>}
    </div>
  );
}

function CredentialsForm({ client, role, registration, linkError }: EntryProps & { role: PortalRole; registration: boolean }) {
  const [mode, setMode] = useState<Mode>(registration ? "signup" : "signin");
  const [confirmationSent, setConfirmationSent] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const next = useSearchParams().get("next");
  const returnQuery = next && role === "patient" ? `?next=${encodeURIComponent(loginDestination("patient", next))}` : "";
  const signInUrl = "/login/" + role + returnQuery;
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [dismissedLinkError, setDismissedLinkError] = useState(false);

  function switchTo(next: Mode) {
    setMode(next);
    setUnconfirmed(false);
    setError("");
    setNotice("");
    setDismissedLinkError(true);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || busy) return;
    const fields = new FormData(event.currentTarget);
    const password = String(fields.get("password") ?? "");
    const credentials = { email: email.trim(), password };
    setUnconfirmed(false);
    setError("");
    setNotice("");
    setDismissedLinkError(true);
    setBusy(true);
    try {
      if (mode === "reset") {
        const { error } = await client.auth.resetPasswordForEmail(credentials.email, { redirectTo: new URL("/portal", window.location.origin).href });
        if (error) throw error;
        switchTo("signin");
        setNotice("If your account uses this email, you’ll receive a link to choose a new password.");
      } else if (mode === "signup") {
        const fullName = String(fields.get("fullName") ?? "").trim();
        if (!fullName) throw new Error("Enter your full name to create an account.");
        const metadata = role === "doctor" ? { full_name: fullName, doctor_application: readLicense(fields) } : { full_name: fullName };
        const { data, error } = await client.auth.signUp({
          ...credentials,
          options: { emailRedirectTo: confirmationRedirect(role), data: metadata },
        });
        if (error) throw error;
        if (!data.session) setConfirmationSent(true);
      } else {
        const { error } = await client.auth.signInWithPassword(credentials);
        if (error?.code === "email_not_confirmed") {
          setUnconfirmed(true);
          setError("Confirm your email address before signing in.");
          return;
        }
        if (error) throw error;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "We couldn’t reach your account. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (confirmationSent) return (
    <section className={styles.card} aria-labelledby="confirmation-heading">
      <h2 id="confirmation-heading">Check your email</h2>
      <p role="status">If this is a new account, open the confirmation link in the email sent to <strong>{email.trim()}</strong>. If you already have an account, you can sign in.</p>
      {client && <ConfirmationHelp client={client} email={email.trim()} role={role} />}
      <SiteLink href={signInUrl} className="btn btn-solid">Continue to {role} sign-in</SiteLink>
    </section>
  );

  return (
    <section className={styles.card} aria-labelledby="access-heading">
      <h2 id="access-heading">{mode === "signup" ? "Your details" : mode === "reset" ? "Reset your password" : "Sign in"}</h2>
      {mode === "signup" && <p>{role === "doctor" ? "Enter the name and number listed on your medical registration." : "Use an email address you can access to confirm your account."}</p>}
      {mode === "reset" && <p>Enter your account email to request a password reset link.</p>}
      {!client && <p role="status" className={styles.notice}>The care portal is temporarily unavailable. <SiteLink href="/contact">Contact Medtours</SiteLink> for assistance.</p>}
      {linkError && !dismissedLinkError && <p role="alert" className={styles.error}>This email link could not be opened. Sign in or request a new link.</p>}
      {notice && <p role="status" className={styles.notice}>{notice}</p>}
      {role === "patient" && mode !== "reset" && <>
        <button type="button" className={`btn btn-ghost ${styles.google}`} disabled={busy || !client} onClick={async () => {
          if (!client || busy) return;
          setError("");
          setBusy(true);
          const { error } = await client.auth.signInWithOAuth({
            provider: "google",
            options: { redirectTo: new URL(next ? loginDestination("patient", next) : "/portal", window.location.origin).href },
          });
          if (error) { setError(error.message || "Google sign-in isn’t available right now. Use your email instead."); setBusy(false); }
        }}>
          <svg viewBox="0 0 18 18" aria-hidden="true"><path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z"/><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z"/><path fill="#FBBC05" d="M3.97 10.72a5.4 5.4 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.33z"/><path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z"/></svg>
          Continue with Google
        </button>
        <p className={styles.divider}><span>or use your email</span></p>
      </>}
      <form onSubmit={submit} className={styles.form} aria-busy={busy}>
        <fieldset disabled={busy || !client}>
          {mode === "signup" && (
            <div className="field">
              <label htmlFor="portal-signup-name">Full name</label>
              <input id="portal-signup-name" name="fullName" type="text" autoComplete="name" maxLength={maxAccountNameLength} required />
            </div>
          )}
          {role === "doctor" && mode === "signup" && <LicenseFields />}
          <div className="field">
            <label htmlFor="portal-email">Email address</label>
            <input id="portal-email" name="email" type="email" autoComplete="email" value={email}
              onChange={event => {
                setEmail(event.target.value);
                if (unconfirmed) { setUnconfirmed(false); setError(""); }
              }} required />
          </div>
          {mode !== "reset" && (
            <div className="field">
              <label htmlFor="portal-password">Password</label>
              <input key={mode} id="portal-password" name="password" type="password"
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                minLength={mode === "signup" ? 8 : undefined} aria-describedby={mode === "signup" ? "password-hint" : undefined} required />
              {mode === "signup" && <small id="password-hint">Use at least 8 characters.</small>}
            </div>
          )}
          <button type="submit" className="btn btn-solid">{busy ? "Please wait…" : actions[mode]}</button>
        </fieldset>
        {error && <p role="alert" className={styles.error}>{error}</p>}
      </form>
      {unconfirmed && client && <ConfirmationHelp client={client} email={email.trim()} role={role} />}
      <div className={styles.links}>
        {mode === "signin" ? <>
          {role === "patient" && <SiteLink href={"/register" + returnQuery}>Create a patient account</SiteLink>}
          {role === "doctor" && <SiteLink href="/register/doctor">Register as a doctor</SiteLink>}
          <button type="button" disabled={busy} onClick={() => switchTo("reset")}>Forgot password?</button>
        </> : mode === "signup" ? <span>Already have an account? <SiteLink href={signInUrl}>Sign in</SiteLink></span>
          : <button type="button" disabled={busy} onClick={() => switchTo("signin")}>Back to sign in</button>}
      </div>
      {!registration && <SiteLink href="/portal" className={styles.changeLogin}>Change login type</SiteLink>}
    </section>
  );
}
