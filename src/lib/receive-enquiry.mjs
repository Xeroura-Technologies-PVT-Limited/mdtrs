import { createHash, randomUUID } from "node:crypto";
import { attachmentError, careOptions, maxAttachmentBytes, maxAttachmentMiB } from "./enquiry.mjs";
import { getEnquiryRecipients, getResendOrigin } from "./server/environment.mjs";

const maxRequestBytes = maxAttachmentBytes + 128 * 1024;
const fieldLimits = { role: 20, name: 120, country: 80, phone: 40, email: 160, care: 60, message: 4000, consent: 3 };
const emailPattern = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/u;
const response = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

class InvalidEnquiry extends Error {
  constructor(message, status = 422) { super(message); this.status = status; }
}

/** Count the bytes arriving over the network, including requests without a Content-Length. */
async function readForm(request) {
  const contentType = request.headers.get("content-type") || "";
  if (!/^(multipart\/form-data|application\/x-www-form-urlencoded)(?:;|$)/i.test(contentType)) {
    throw new InvalidEnquiry("Submit the enquiry using the website form.", 415);
  }
  const multipart = /^multipart\/form-data/i.test(contentType);
  // Text-only clients never need the attachment budget.
  const limit = multipart ? maxRequestBytes : 64 * 1024;
  const tooLarge = () => new InvalidEnquiry(`Keep the combined size of your reports within ${maxAttachmentMiB} MiB.`, 413);
  if (Number(request.headers.get("content-length")) > limit) throw tooLarge();
  if (!request.body) throw new InvalidEnquiry("We couldn't read the form.", 400);
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        void reader.cancel().catch(() => {});
        throw tooLarge();
      }
      chunks.push(value);
    }
    const body = Buffer.concat(chunks, size);
    if (multipart) {
      const boundary = /;\s*boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType);
      const token = boundary?.[1] ?? boundary?.[2];
      if (!token || token.length > 70) throw new InvalidEnquiry("We couldn't read the form.", 400);
      // Limit parsed parts even when many small files fit within the byte limit.
      const delimiter = Buffer.from("\r\n--" + token);
      let offset = 0;
      let parts = 0;
      while ((offset = body.indexOf(delimiter, offset)) !== -1) {
        if (++parts > 24) throw new InvalidEnquiry("Too many fields or reports in this enquiry.");
        offset += delimiter.length;
      }
    }
    return await new Response(body, { headers: { "Content-Type": contentType } }).formData();
  } catch (error) {
    if (error instanceof InvalidEnquiry) throw error;
    throw new InvalidEnquiry("We couldn't read the form.", 400);
  } finally {
    reader.releaseLock();
  }
}

function readDetails(form) {
  const details = {};
  for (const [key, limit] of Object.entries(fieldLimits)) {
    const values = form.getAll(key);
    const value = values[0] ?? "";
    if (values.length > 1 || typeof value !== "string" || value.length > limit) {
      throw new InvalidEnquiry("Check the " + key + " field and try again.");
    }
    if (key !== "message" && /[\r\n\u0000]/.test(value)) throw new InvalidEnquiry("Enter each contact detail on a single line.");
    details[key] = value.trim();
  }
  details.role ||= "patient";
  if (!["patient", "attender"].includes(details.role)) throw new InvalidEnquiry("Choose guest or companion.");
  if (!details.name || !details.country || !details.phone) throw new InvalidEnquiry("Please add your name, country and phone number.");
  if (!/^[+\d\s().-]+$/.test(details.phone) || !/^\d{6,20}$/.test(details.phone.replace(/\D/g, ""))) {
    throw new InvalidEnquiry("Enter a valid phone or WhatsApp number with its country code.");
  }
  if (details.email && !emailPattern.test(details.email)) throw new InvalidEnquiry("Enter a valid email address.");
  if (details.care && !careOptions.includes(details.care)) throw new InvalidEnquiry("Choose one of the listed care options.");
  if (details.consent !== "yes") throw new InvalidEnquiry("Please tick the consent box so we can contact you.");
  return { ...details, consent: true };
}

function hasReportSignature(filename, bytes) {
  const ext = filename.split(".").pop().toLowerCase();
  switch (ext) {
    case "pdf": return bytes.subarray(0, 1024).includes(Buffer.from("%PDF-"));
    case "png": return bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
    case "jpg": case "jpeg": return bytes.subarray(0, 3).toString("hex") === "ffd8ff";
    case "doc": return bytes.subarray(0, 8).toString("hex") === "d0cf11e0a1b11ae1";
    case "docx": return bytes.subarray(0, 4).toString("hex") === "504b0304" && bytes.includes(Buffer.from("word/document.xml"));
    case "heic": return bytes.toString("ascii", 4, 8) === "ftyp" && /heic|heix|hevc|hevx|mif1/.test(bytes.toString("ascii", 8, 60));
    default: return false;
  }
}

async function readReports(form) {
  const entries = form.getAll("files");
  if (entries.some(file => typeof file === "string")) throw new InvalidEnquiry("Choose report files to attach.");
  const files = entries.filter(file => file.name || file.size);
  const error = attachmentError(files);
  if (error) throw new InvalidEnquiry(error, files.reduce((n, file) => n + file.size, 0) > maxAttachmentBytes ? 413 : 422);
  return Promise.all(files.map(async file => {
    if (!file.size || file.name.length > 180 || /[\\/\x00-\x1f\x7f]/.test(file.name)) {
      throw new InvalidEnquiry("Attach a non-empty report with a valid filename.");
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    if (!hasReportSignature(file.name, bytes)) throw new InvalidEnquiry("A report does not match its file type. Export the report again and retry.");
    return { filename: file.name, content: bytes.toString("base64") };
  }));
}

async function post(channel, url, headers, payload, send) {
  let status;
  try {
    const result = await send(url, { method: "POST", headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(12000), cache: "no-store", redirect: "error" });
    if (result.ok) return true;
    status = result.status;
  } catch {
    status = "unreachable";
  }
  // Provider bodies and exception messages may contain submitted health information.
  console.warn(JSON.stringify({ event: "enquiry_delivery_failed", channel, status }));
  return false;
}

/** @param {Request} request */
export async function receiveEnquiry(request, env = process.env, send = fetch) {
  try {
    const form = await readForm(request);
    const details = readDetails(form);
    const reports = await readReports(form);
    const submission = request.headers.get("Idempotency-Key") ?? randomUUID();
    if (!/^[a-z\d-]{1,96}$/i.test(submission)) throw new InvalidEnquiry("Please submit your enquiry again.");
    // Include the payload so edited forms are saved independently from network retries.
    const id = createHash("sha256").update(submission).update(JSON.stringify([details, reports])).digest("hex");
    const dbKey = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
    const url = env.NEXT_PUBLIC_SUPABASE_URL;
    const recipients = getEnquiryRecipients(env.ENQUIRY_TO);
    const emailReady = env.RESEND_API_KEY && env.ENQUIRY_FROM && recipients.length;
    const dbReady = Boolean(dbKey && url);
    if (!dbReady && !emailReady) return response({ error: "Online enquiries are temporarily unavailable." }, 503);

    if (dbReady) {
      const headers = { apikey: dbKey, Prefer: "resolution=ignore-duplicates,return=minimal" };
      // Modern Supabase secret keys use apikey alone. Legacy service role keys are JWTs.
      if (!dbKey.startsWith("sb_secret_")) headers.Authorization = "Bearer " + dbKey;
      const saved = await post("database", new URL("/rest/v1/treatment_enquiries?on_conflict=id", url), headers, { id, ...details, reports }, send);
      if (!saved) return response({ error: "We couldn't save your enquiry just now. Please try again." }, 503);
    }
    let delivered = false;
    if (emailReady) {
      const text = [
        "New treatment enquiry", "Enquirer: " + details.role, "Name: " + details.name, "Country: " + details.country,
        "Phone / WhatsApp: " + details.phone, "Email: " + (details.email || "—"), "Care needed: " + (details.care || "—"),
        "", "About the condition", details.message || "—",
      ].join("\n");
      delivered = await post("email", getResendOrigin(env) + "/emails", { Authorization: "Bearer " + env.RESEND_API_KEY, "Idempotency-Key": id }, {
        from: env.ENQUIRY_FROM, to: recipients, reply_to: details.email || undefined,
        subject: "New Medtours treatment enquiry", text, attachments: reports,
      }, send);
      if (!delivered && !dbReady) return response({ error: "We couldn't send your enquiry just now. Please try again." }, 502);
    }
    return response({ ok: true, saved: dbReady, delivered });
  } catch (error) {
    if (error instanceof InvalidEnquiry) return response({ error: error.message }, error.status);
    return response({ error: "We couldn't receive your enquiry just now." }, 500);
  }
}
