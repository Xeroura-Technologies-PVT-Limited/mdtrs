"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SiteLink } from "@/components/site/SiteLink";
import { carePhotos } from "@/lib/care-photos";
import { usePortalSession } from "./PortalSession";
import { AdminAssignments } from "./AdminAssignments";
import { AdminBookings } from "./AdminBookings";
import { readRpc, usePortalRead } from "./workspace-data";
import access from "./access.module.css";
import workspace from "./workspace.module.css";
import styles from "./admin.module.css";

type Application = {
  user_id: string;
  full_name: string;
  email: string;
  licensing_authority: string;
  registration_number: string;
  submitted_at: string;
  email_confirmed: boolean;
};
type Decision = "approve" | "decline";
const pageSize = 8;

const adminTabs = [
  { section: "applications", href: "/admin", label: "Doctor applications" },
  { section: "assignments", href: "/admin/assignments", label: "Assign patients" },
  { section: "bookings", href: "/admin/bookings", label: "Bookings" },
] as const;
type AdminSection = (typeof adminTabs)[number]["section"];

export function AdminPortal({ login = false, section = "applications" }: { login?: boolean; section?: AdminSection }) {
  const session = usePortalSession();
  const { user, client, isAdmin, adminLoading } = session;
  const router = useRouter();
  let destination: string | null = null;
  if (user === null && !login) destination = "/login/admin";
  if (user && session.choosePassword) destination = "/portal";
  else if (user && isAdmin === true && login) destination = "/admin";
  useEffect(() => {
    if (destination) router.replace(destination);
  }, [destination, router]);

  let content;
  if (destination || user === undefined || (user && adminLoading)) {
    content = <p role="status">Opening the admin portal…</p>;
  } else if (!user || !client) {
    content = <AdminLogin client={client} />;
  } else if (isAdmin !== true) {
    content = <section className={access.card}>
      <h1>{isAdmin === null ? "Check administrator access" : "Administrator access required"}</h1>
      {isAdmin === null ? <>
        <p role="alert">We couldn’t check your access. Please try again.</p>
        <button className="btn btn-ghost" onClick={session.refreshAdmin}>Try again</button>
      </> : <p>You’re signed in as <strong>{user.email}</strong>. Doctor applications are available to authorised Medtours administrators.</p>}
      <div className={workspace.actions}><SiteLink href="/portal" className="btn btn-ghost">Return to care portal</SiteLink><SignOut /></div>
    </section>;
  } else {
    content = <>
      <header className={access.accountHeader}>
        <div><h1>Admin portal</h1><p>Signed in as <strong>{user.email}</strong></p></div>
        <SignOut />
      </header>
      <nav className={access.workspaceNav} aria-label="Admin sections">
        {adminTabs.map(tab => <SiteLink key={tab.section} href={tab.href}
          aria-current={tab.section === section ? "page" : undefined}>{tab.label}</SiteLink>)}
      </nav>
      {section === "assignments"
        ? <AdminAssignments key={user.id} client={client} />
        : section === "bookings"
          ? <AdminBookings key={user.id} client={client} />
          : <ApplicationQueue key={user.id} client={client} adminId={user.id} />}
    </>;
  }
  return <div className={access.page}><div className={access.wrap}>{content}</div></div>;
}

function SignOut() {
  const { signOut, signingOut, signOutError } = usePortalSession();
  return <div>
    <button type="button" className="btn btn-ghost" disabled={signingOut} onClick={signOut}>{signingOut ? "Signing out…" : "Sign out"}</button>
    {signOutError && <p className={access.error} role="alert">Sign-out failed. Try again.</p>}
  </div>;
}

function AdminLogin({ client }: { client: SupabaseClient | null }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const { error } = await client.auth.signInWithPassword({
        email: String(fields.get("email") ?? "").trim(), password: String(fields.get("password") ?? ""),
      });
      if (error) {
        if (error.code === "invalid_credentials") setError("Check your email address and password and try again.");
        else if (error.code === "email_not_confirmed") setError("Confirm your account email before signing in.");
        else if (error.status === 429) setError("Too many sign-in attempts. Please wait and try again.");
        else throw error;
      }
    } catch {
      setError("We couldn’t sign you in. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return <div className={access.access} data-auth-page="">
    <div className={access.intro}>
      <img {...carePhotos.reports} alt="" sizes="(max-width: 760px) 94vw, (min-width: 1300px) 600px, 49vw" />
      <h1>Admin login</h1>
      <p>Review medical registrations and grant doctor portal access.</p>
    </div>
    <section className={access.card} aria-labelledby="admin-signin">
      <h2 id="admin-signin">Sign in</h2>
      {!client && <p role="alert" className={access.notice}>The admin portal is temporarily unavailable. Please try again later.</p>}
      <form onSubmit={signIn} className={access.form} aria-busy={busy}>
        <fieldset disabled={busy || !client}>
          <div className="field">
            <label htmlFor="admin-email">Email address</label>
            <input id="admin-email" name="email" type="email" autoComplete="username" required />
          </div>
          <div className="field">
            <label htmlFor="admin-password">Password</label>
            <input id="admin-password" name="password" type="password" autoComplete="current-password" required />
          </div>
          <button type="submit" className="btn btn-solid">{busy ? "Signing in…" : "Sign in"}</button>
        </fieldset>
        {error && <p className={access.error} role="alert">{error}</p>}
      </form>
      <SiteLink href="/portal" className={access.changeLogin}>Other logins</SiteLink>
    </section>
  </div>;
}

function ApplicationQueue({ client, adminId }: { client: SupabaseClient; adminId: string }) {
  const [page, setPage] = useState(0);
  const [notice, setNotice] = useState("");
  const read = useCallback((signal: AbortSignal) => readRpc<Application[]>(client, "list_pending_doctor_registrations", {
    p_limit: pageSize + 1, p_offset: page * pageSize,
  }, signal), [client, page]);
  const { state, refresh } = usePortalRead(read);
  const rows = state.status === "ready" ? state.data ?? [] : [];
  return <section className={workspace.stack} aria-labelledby="queue-heading">
    <div className={styles.toolbar}>
      <div className={workspace.sectionHeader}>
        <h2 id="queue-heading">Pending applications</h2>
        <p>Verify the applicant’s identity and registration with the listed licensing authority before approving access.</p>
      </div>
      <button type="button" className="btn btn-ghost" disabled={state.status === "loading"} onClick={refresh}>Refresh applications</button>
    </div>
    {notice && <p className={access.notice} role="status">{notice}</p>}
    {state.status === "loading" && <p role="status">Loading applications…</p>}
    {state.status === "error" && <p className={access.error} role="alert">We couldn’t load the applications. Refresh the list to try again.</p>}
    {state.status === "ready" && !rows.length && <p className={workspace.panel}>{page ? "No more applications on this page." : "No pending applications."}</p>}
    {rows.length > 0 && <div className={styles.cards}>{rows.slice(0, pageSize).map(row =>
      <ReviewCard key={row.user_id + row.submitted_at} client={client} row={row} own={row.user_id === adminId}
        onSaved={decision => {
          setNotice(row.full_name + (decision === "approve" ? " was approved." : " was declined."));
          if (page > 0 && rows.length === 1) setPage(page - 1);
          else refresh();
        }} />
    )}</div>}
    {(page > 0 || rows.length > pageSize) && <nav className={workspace.actions} aria-label="Applications pagination">
      {page > 0 && <button type="button" className="btn btn-ghost" onClick={() => setPage(page - 1)}>Previous page</button>}
      {rows.length > pageSize && <button type="button" className="btn btn-ghost" onClick={() => setPage(page + 1)}>Next page</button>}
    </nav>}
  </section>;
}

function decisionError(code: string, message: string) {
  if (code === "P0002") return "This application has changed. Refresh the list to see its current status.";
  if (code === "42501") return "Your account cannot review this application.";
  if (code === "22023") return "Enter a reason of up to 1,000 characters.";
  if (code === "P0001" && message.includes("patient assignments")) return "This account has active patient assignments. Resolve them before granting doctor access.";
  if (code === "P0001" && message.includes("confirm their email")) return "The applicant must confirm their email before approval.";
  return "We couldn’t confirm the decision. Refresh the list before trying again.";
}

function ReviewCard({ client, row, own, onSaved }: {
  client: SupabaseClient; row: Application; own: boolean; onSaved: (decision: Decision) => void;
}) {
  const [declining, setDeclining] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const titleId = "applicant-" + row.user_id;
  const reasonId = "review-reason-" + row.user_id;
  async function decide(decision: Decision, reason: string | null = null) {
    if (busy || own) return;
    if (decision === "decline" && !reason) { setError("Enter a reason for the applicant."); return; }
    setBusy(true);
    setError("");
    try {
      const { error } = await client.rpc("review_doctor_registration", {
        p_user_id: row.user_id, p_submitted_at: row.submitted_at, p_decision: decision, p_review_note: reason,
      });
      if (error) setError(decisionError(error.code, error.message));
      else onSaved(decision);
    } catch {
      setError("We couldn’t confirm the decision. Refresh the list before trying again.");
    } finally {
      setBusy(false);
    }
  }
  function decline(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = String(new FormData(event.currentTarget).get("reason") ?? "").trim();
    void decide("decline", reason);
  }
  return <article className={workspace.panel} aria-labelledby={titleId} data-user-id={row.user_id} aria-busy={busy}>
    <header><h3 className={styles.name} id={titleId}>{row.full_name}</h3>
      <p>{row.email}</p>
    </header>
    <dl className={workspace.details}>
      <div><dt>Medical licensing authority</dt><dd>{row.licensing_authority}</dd></div>
      <div><dt>Medical registration number</dt><dd>{row.registration_number}</dd></div>
      <div><dt>Submitted</dt><dd><time dateTime={row.submitted_at}>{new Date(row.submitted_at).toLocaleString()}</time></dd></div>
      <div><dt>Email status</dt><dd>{row.email_confirmed ? "Confirmed" : "Confirmation required before approval"}</dd></div>
    </dl>
    {own ? <p>Another administrator must review your application.</p> : declining ? <form className={access.form} onSubmit={decline}>
      <fieldset disabled={busy}>
        <div className="field">
          <label htmlFor={reasonId}>Reason for the applicant</label>
          <textarea id={reasonId} name="reason" rows={3} maxLength={1000} required autoFocus />
          <small>The applicant will see this reason and can resubmit corrected details.</small>
        </div>
        <div className={workspace.actions}>
          <button className="btn btn-solid" type="submit">Confirm decline</button>
          <button className="btn btn-ghost" type="button" onClick={() => { setDeclining(false); setError(""); }}>Cancel</button>
        </div>
      </fieldset>
    </form> : <div className={workspace.actions}>
      <button className="btn btn-solid" type="button" disabled={busy || !row.email_confirmed} onClick={() => decide("approve")}>Approve</button>
      <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => { setDeclining(true); setError(""); }}>Decline</button>
    </div>}
    {error && <p className={access.error} role="alert">{error}</p>}
  </article>;
}
