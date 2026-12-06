"use client";

import { useRef, useState } from "react";
import { SITE } from "@/lib/site";
import { usePortalSession } from "@/components/portal/PortalSession";
import { attachmentError, careOptions, maxAttachmentMiB, reportAccept } from "@/lib/enquiry.mjs";

type Status = "idle" | "sending" | "sent" | "error";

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
  if (user === undefined) return <p role="status">Opening the enquiry form…</p>;
  return <QuoteForm key={user?.id ?? "guest"} {...props}
    patientName={role === "patient" ? name : ""}
    patientEmail={role === "patient" ? user?.email : undefined} />;
}

function QuoteForm({
  idPrefix = "f", defaultRole = "patient", defaultCare, defaultMessage, onDone, patientName, patientEmail,
}: EnquiryProps & { patientName: string; patientEmail?: string }) {
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const submission = useRef("");
  const id = (k: string) => `${idPrefix}-${k}`;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (status === "sending") return;
    const form = e.currentTarget;
    const data = new FormData(form);
    const miss: string[] = [];
    if (!String(data.get("name") || "").trim()) miss.push("your name");
    if (!String(data.get("country") || "").trim()) miss.push("your country");
    if (!String(data.get("phone") || "").trim()) miss.push("a phone number");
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
      if (!res.ok || !body.ok || (!body.saved && !body.delivered)) throw new Error(body.error || "We couldn't confirm receipt of your enquiry.");
      setStatus("sent");
      form.reset();
    } catch (err) {
      setStatus("error");
      setError(
        `${err instanceof Error ? err.message : "We couldn't send your enquiry."} You can also reach us on WhatsApp or by phone at ${SITE.phone}.`,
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
          Your enquiry has reached our team. A coordinator will reply by phone or WhatsApp, usually within one working day.
        </p>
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
        <label htmlFor={id("email")}>Email (optional)</label>
        <input id={id("email")} name="email" type="email" autoComplete="email" defaultValue={patientEmail} maxLength={160} />
      </div>
      <div className="field">
        <label htmlFor={id("msg")}>About the condition</label>
        <textarea id={id("msg")} name="message" rows={3} maxLength={4000} defaultValue={defaultMessage} placeholder="Diagnosis, current treatment, when you hope to travel" />
      </div>
      <div className="field">
        <label htmlFor={id("files")}>Medical reports (optional, up to 5 files and {maxAttachmentMiB} MiB total)</label>
        <input id={id("files")} name="files" type="file" multiple accept={reportAccept} />
      </div>
      <label className="consent">
        <input type="checkbox" name="consent" value="yes" required /> I agree that Medtours may contact me about this enquiry and keep my details securely, as described in the privacy notice.
      </label>
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      <button className="btn btn-solid" type="submit" style={{ justifyContent: "center" }} disabled={status === "sending"}>
        {status === "sending" ? "Sending…" : "Get a Treatment Quote"}
      </button>
    </form>
  );
}
