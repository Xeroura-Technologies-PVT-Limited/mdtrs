import { parseAttachmentLimit } from "../enquiry.mjs";

function checkOrigin(name, value, deployed) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be an absolute HTTP or HTTPS origin.`);
  }
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new Error(`${name} must be an HTTP or HTTPS origin without credentials, a path, query or fragment.`);
  }
  const loopback = /^(?:localhost\.?|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|\[::1\])$/i.test(url.hostname);
  if (deployed && !loopback && url.protocol !== "https:") throw new Error(`${name} must use HTTPS for a deployed non-loopback origin.`);
  return url.origin;
}

function keyRole(key) {
  const sections = key.split(".");
  if (sections.length !== 3) return null;
  try {
    return JSON.parse(Buffer.from(sections[1], "base64url").toString("utf8")).role;
  } catch {
    return null;
  }
}

const addressPattern = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/u;

export function getEnquiryRecipients(value) {
  const recipients = (value || "").split(",").map(address => address.trim()).filter(Boolean);
  return recipients.every(address => addressPattern.test(address)) ? recipients : [];
}

function getStage(env) {
  const stage = env.APP_ENV || (env.NODE_ENV === "production" ? "production" : "development");
  if (!["development", "staging", "production", "test"].includes(stage)) {
    throw new Error("APP_ENV must be development, staging, production or test.");
  }
  return stage;
}

export function getResendOrigin(env = process.env) {
  const stage = getStage(env);
  return checkOrigin("RESEND_API_BASE_URL", env.RESEND_API_BASE_URL || "https://api.resend.com", stage === "staging" || stage === "production");
}

export function readPublicEnvironment(env = process.env) {
  const stage = getStage(env);
  parseAttachmentLimit(env.NEXT_PUBLIC_ENQUIRY_MAX_MIB);
  const deployed = stage === "staging" || stage === "production";
  if (deployed || env.NEXT_PUBLIC_SITE_URL) checkOrigin("NEXT_PUBLIC_SITE_URL", env.NEXT_PUBLIC_SITE_URL, deployed);
  for (const [name, value] of Object.entries(env)) {
    if (value && name.startsWith("NEXT_PUBLIC_") && (value.startsWith("sb_secret_") || keyRole(value) === "service_role")) {
      throw new Error(`${name} contains a server-only Supabase key. Use a publishable or legacy anon key in the browser.`);
    }
  }
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  let supabaseUrl = "";
  if (deployed || url || key) {
    if (!url || !key) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY together.");
    supabaseUrl = checkOrigin("NEXT_PUBLIC_SUPABASE_URL", url, deployed);
    if (!key.startsWith("sb_publishable_") && keyRole(key) !== "anon") {
      throw new Error("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY must be a publishable or legacy anon key.");
    }
  }
  return { stage, supabaseUrl, publishableKey: key };
}

export function readRuntimeEnvironment(env = process.env) {
  const publicSettings = readPublicEnvironment(env);
  const serverKey = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  if (serverKey && !publicSettings.supabaseUrl) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY together.");
  if (serverKey && !serverKey.startsWith("sb_secret_") && keyRole(serverKey) !== "service_role") {
    throw new Error("SUPABASE_SECRET_KEY must be a secret or legacy service_role key.");
  }
  getResendOrigin(env);
  const from = env.ENQUIRY_FROM?.trim() || "";
  const senderAddress = /^[^<>\r\n]+<([^<>]+)>$/u.exec(from)?.[1] || from;
  const emailDelivery = Boolean(env.RESEND_API_KEY && addressPattern.test(senderAddress) && getEnquiryRecipients(env.ENQUIRY_TO).length);
  if (env.RESEND_API_KEY && !emailDelivery) throw new Error("Set ENQUIRY_FROM and valid ENQUIRY_TO addresses for Resend delivery.");
  const enquiriesConfigured = Boolean(serverKey || emailDelivery);
  if ((publicSettings.stage === "staging" || publicSettings.stage === "production") && !enquiriesConfigured) {
    throw new Error("Configure SUPABASE_SECRET_KEY for enquiry storage or RESEND_API_KEY, ENQUIRY_FROM and ENQUIRY_TO for email delivery.");
  }
  return { ...publicSettings, enquiriesConfigured, enquiryStorage: Boolean(serverKey), enquiryEmail: emailDelivery };
}
