"use client";

import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import styles from "./access.module.css";

// Google's own button runs on this site's origin, so Google's popup names
// medtoursin.com instead of the Supabase project address. Supabase verifies the
// returned ID token. Without a client ID (local and preview builds) or if
// Google's script fails to load, the redirect flow through Supabase is used.

type GoogleId = {
  initialize(options: {
    client_id: string;
    callback: (response: { credential?: string }) => void;
    nonce: string;
    ux_mode: "popup";
    use_fedcm_for_button?: boolean;
    itp_support?: boolean;
  }): void;
  renderButton(parent: HTMLElement, options: Record<string, string | number>): void;
};

declare global {
  interface Window { google?: { accounts?: { id?: GoogleId } } }
}

const scriptSrc = "https://accounts.google.com/gsi/client";
let scriptLoad: Promise<GoogleId> | undefined;

function loadGoogle() {
  scriptLoad ??= new Promise<GoogleId>((resolve, reject) => {
    const ready = () => window.google?.accounts?.id ? resolve(window.google.accounts.id) : reject(new Error("Google sign-in did not load."));
    if (window.google?.accounts?.id) return ready();
    const script = document.createElement("script");
    script.src = scriptSrc;
    script.async = true;
    script.onload = ready;
    script.onerror = () => reject(new Error("Google sign-in did not load."));
    document.head.appendChild(script);
  }).catch(error => {
    scriptLoad = undefined;
    throw error;
  });
  return scriptLoad;
}

// Google receives the SHA-256 of the nonce; Supabase checks the token against the raw value.
async function createNonce() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const raw = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw)));
  return { raw, hashed: Array.from(digest, b => b.toString(16).padStart(2, "0")).join("") };
}

const googleMark = <svg viewBox="0 0 18 18" aria-hidden="true"><path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z"/><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z"/><path fill="#FBBC05" d="M3.97 10.72a5.4 5.4 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.33z"/><path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z"/></svg>;

export function GoogleSignIn({ client, busy, setBusy, setError, redirectTo }: {
  client: SupabaseClient | null;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  setError: (message: string) => void;
  redirectTo: () => string;
}) {
  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  const slot = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"loading" | "google" | "redirect">(clientId ? "loading" : "redirect");

  useEffect(() => {
    if (!clientId || !client) return;
    let cancelled = false;
    (async () => {
      try {
        const [google, nonce] = await Promise.all([loadGoogle(), createNonce()]);
        if (cancelled || !slot.current) return;
        google.initialize({
          client_id: clientId,
          nonce: nonce.hashed,
          ux_mode: "popup",
          use_fedcm_for_button: true,
          itp_support: true,
          callback: async ({ credential }) => {
            if (!credential) { setError("Google sign-in was cancelled. Try again or use your email."); return; }
            setError("");
            setBusy(true);
            const { error } = await client.auth.signInWithIdToken({ provider: "google", token: credential, nonce: nonce.raw });
            if (error) setError(error.message || "Google sign-in isn’t available right now. Use your email instead.");
            setBusy(false);
          },
        });
        const width = Math.min(400, Math.max(200, Math.round(slot.current.getBoundingClientRect().width)));
        google.renderButton(slot.current, {
          type: "standard", theme: "outline", size: "large", shape: "pill",
          text: "continue_with", logo_alignment: "center", width,
        });
        setMode("google");
      } catch {
        if (!cancelled) setMode("redirect");
      }
    })();
    return () => { cancelled = true; };
  }, [clientId, client, setBusy, setError]);

  if (mode !== "redirect") {
    return <div ref={slot} className={styles.googleSlot} aria-busy={mode === "loading" || busy} inert={busy || undefined} />;
  }

  return (
    <button type="button" className={`btn btn-ghost ${styles.google}`} disabled={busy || !client} onClick={async () => {
      if (!client || busy) return;
      setError("");
      setBusy(true);
      const { error } = await client.auth.signInWithOAuth({ provider: "google", options: { redirectTo: redirectTo() } });
      if (error) { setError(error.message || "Google sign-in isn’t available right now. Use your email instead."); setBusy(false); }
    }}>
      {googleMark}
      Continue with Google
    </button>
  );
}
