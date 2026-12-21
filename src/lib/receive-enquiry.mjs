import { createHash, randomUUID } from "node:crypto";
import { attachmentError, careOptions, maxAttachmentBytes, maxAttachmentMiB } from "./enquiry.mjs";
import { availableSlots, findSlot, formatSlot, isMonthKey, isValidTimeZone, slotsForVisitorMonth, CLINIC_TIMEZONE } from "./booking.mjs";
import { calendarConfigured, calendarMocked, createCallEvent, deleteCallEvent } from "./google-calendar.mjs";
import { getEnquiryRecipients, getResendOrigin } from "./server/environment.mjs";

const maxRequestBytes = maxAttachmentBytes + 128 * 1024;
const fieldLimits = { role: 20, name: 120, country: 80, phone: 40, email: 160, care: 60, message: 4000, consent: 3, slotStart: 40, timezone: 80 };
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
      const token = boundary?.[1] ?? boundary?.[2] ?? "";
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
  if (!details.email || !emailPattern.test(details.email)) throw new InvalidEnquiry("Enter a valid email address so we can send the Google Meet invite.");
  if (details.care && !careOptions.includes(details.care)) throw new InvalidEnquiry("Choose one of the listed care options.");
  if (details.consent !== "yes") throw new InvalidEnquiry("Please tick the consent box so we can contact you.");
  if (!details.slotStart || Number.isNaN(new Date(details.slotStart).getTime())) throw new InvalidEnquiry("Choose a one-hour call time.");
  details.slotStart = new Date(details.slotStart).toISOString();
  details.timezone = details.timezone || "Asia/Kolkata";
  if (!isValidTimeZone(details.timezone)) throw new InvalidEnquiry("Choose a valid time zone.");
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

function dbHeaders(dbKey, extra = {}) {
  const headers = { apikey: dbKey, ...extra };
  if (!dbKey.startsWith("sb_secret_")) headers.Authorization = "Bearer " + dbKey;
  return headers;
}

async function post(channel, url, headers, payload, send) {
  let status;
  try {
    const result = await send(url, { method: "POST", headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(12000), cache: "no-store", redirect: "error" });
    if (result.ok) return { ok: true, status: result.status };
    status = result.status;
  } catch {
    status = "unreachable";
  }
  console.warn(JSON.stringify({ event: "enquiry_delivery_failed", channel, status }));
  return { ok: false, status };
}

async function loadExisting(url, dbKey, id, send) {
  try {
    const result = await send(new URL("/rest/v1/treatment_enquiries?id=eq." + id + "&select=id,meet_url,slot_start,calendar_event_id", url), {
      headers: dbHeaders(dbKey), signal: AbortSignal.timeout(12000), cache: "no-store", redirect: "error",
    });
    if (!result.ok) return null;
    const rows = await result.json();
    return Array.isArray(rows) ? rows[0] || null : null;
  } catch {
    return null;
  }
}

export async function listOpenSlots(env = process.env, _send = fetch, now = new Date(), query = {}) {
  void _send;
  if (!calendarConfigured(env) && !calendarMocked(env) && env.APP_ENV !== "development" && env.NODE_ENV === "production") {
    throw new InvalidEnquiry("Call booking is temporarily unavailable.", 503);
  }
  if (query.month) {
    if (!isMonthKey(query.month)) throw new InvalidEnquiry("Choose a valid month.", 422);
    const timeZone = query.timeZone && isValidTimeZone(query.timeZone) ? query.timeZone : CLINIC_TIMEZONE;
    return slotsForVisitorMonth(query.month, timeZone, now);
  }
  return availableSlots(now);
}

/** @param {Request} request */
export async function receiveEnquiry(request, env = process.env, send = fetch) {
  let createdEvent = "";
  try {
    const form = await readForm(request);
    const details = readDetails(form);
    const reports = await readReports(form);
    const submission = request.headers.get("Idempotency-Key") ?? randomUUID();
    if (!/^[a-z\d-]{1,96}$/i.test(submission)) throw new InvalidEnquiry("Please submit your enquiry again.");
    const id = createHash("sha256").update(submission).update(JSON.stringify([details, reports])).digest("hex");
    const dbKey = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
    const url = env.NEXT_PUBLIC_SUPABASE_URL;
    const recipients = getEnquiryRecipients(env.ENQUIRY_TO);
    const emailReady = env.RESEND_API_KEY && env.ENQUIRY_FROM && recipients.length;
    const dbReady = Boolean(dbKey && url);
    if (!dbReady && !emailReady) return response({ error: "Online booking is temporarily unavailable." }, 503);
    if (!calendarConfigured(env) && !calendarMocked(env)) {
      return response({ error: "Call booking is temporarily unavailable." }, 503);
    }

    if (dbReady) {
      const existing = await loadExisting(url, dbKey, id, send);
      if (existing?.meet_url) {
        return response({ ok: true, saved: true, delivered: false, meetUrl: existing.meet_url, slotStart: existing.slot_start });
      }
    }

    const slot = findSlot(details.slotStart);
    if (!slot) throw new InvalidEnquiry("That time is no longer available. Choose another one-hour slot.", 409);

    const booking = {
      id, ...details, slotStart: slot.start, slotEnd: slot.end,
    };
    let meet;
    try {
      meet = await createCallEvent(env, send, booking);
      createdEvent = meet.eventId;
    } catch {
      console.warn(JSON.stringify({ event: "calendar_booking_failed" }));
      return response({ error: "We couldn't reserve that time on the calendar just now. Please try again." }, 503);
    }

    const record = {
      id, role: details.role, name: details.name, country: details.country, phone: details.phone,
      email: details.email, care: details.care, message: details.message, consent: true, reports,
      slot_start: slot.start, slot_end: slot.end, visitor_timezone: details.timezone,
      meet_url: meet.meetUrl, calendar_event_id: meet.eventId,
    };

    if (dbReady) {
      const saved = await post("database", new URL("/rest/v1/treatment_enquiries?on_conflict=id", url), dbHeaders(dbKey, { Prefer: "resolution=ignore-duplicates,return=minimal" }), record, send);
      if (!saved.ok) {
        await deleteCallEvent(env, send, createdEvent);
        createdEvent = "";
        return response({ error: "We couldn't save your booking just now. Please try again." }, 503);
      }
    }
    let delivered = false;
    if (emailReady) {
      const text = [
        "New scheduled call", "Enquirer: " + details.role, "Name: " + details.name, "Country: " + details.country,
        "Phone / WhatsApp: " + details.phone, "Email: " + details.email, "Care needed: " + (details.care || "—"),
        "Call time: " + formatSlot(slot.start, details.timezone) + " / " + formatSlot(slot.start),
        "Google Meet: " + meet.meetUrl,
        "", "About the condition", details.message || "—",
      ].join("\n");
      delivered = (await post("email", getResendOrigin(env) + "/emails", { Authorization: "Bearer " + env.RESEND_API_KEY, "Idempotency-Key": id }, {
        from: env.ENQUIRY_FROM, to: recipients, reply_to: details.email,
        subject: "New Medtours scheduled call", text, attachments: reports,
      }, send)).ok;
      if (!delivered && !dbReady) {
        await deleteCallEvent(env, send, createdEvent);
        return response({ error: "We couldn't send your booking just now. Please try again." }, 502);
      }
    }
    return response({
      ok: true, saved: dbReady, delivered, meetUrl: meet.meetUrl, slotStart: slot.start,
      slotLabel: formatSlot(slot.start, details.timezone),
    });
  } catch (error) {
    if (createdEvent) await deleteCallEvent(env, send, createdEvent);
    if (error instanceof InvalidEnquiry) return response({ error: error.message }, error.status);
    if (error instanceof Error && error.message.startsWith("calendar_")) {
      return response({ error: "Call booking is temporarily unavailable." }, 503);
    }
    return response({ error: "We couldn't receive your booking just now." }, 500);
  }
}
