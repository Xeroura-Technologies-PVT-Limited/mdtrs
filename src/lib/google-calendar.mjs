import { CLINIC_TIMEZONE } from "./booking.mjs";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const CALENDAR_ROOT = "https://www.googleapis.com/calendar/v3";

let cachedToken = { value: "", expiresAt: 0 };

export function calendarConfigured(env = process.env) {
  return Boolean(env.GOOGLE_CALENDAR_CLIENT_ID && env.GOOGLE_CALENDAR_CLIENT_SECRET && env.GOOGLE_CALENDAR_REFRESH_TOKEN);
}

export function calendarMocked(env = process.env) {
  const stage = env.APP_ENV || (env.NODE_ENV === "production" ? "production" : "development");
  return stage === "test" || env.GOOGLE_CALENDAR_MOCK === "1";
}

function calendarId(env) {
  return encodeURIComponent(env.GOOGLE_CALENDAR_ID || "primary");
}

async function readJson(result) {
  const text = await result.text();
  try { return text ? JSON.parse(text) : {}; } catch { return {}; }
}

async function accessToken(env, send) {
  if (cachedToken.value && cachedToken.expiresAt > Date.now() + 30_000) return cachedToken.value;
  const body = new URLSearchParams({
    client_id: env.GOOGLE_CALENDAR_CLIENT_ID,
    client_secret: env.GOOGLE_CALENDAR_CLIENT_SECRET,
    refresh_token: env.GOOGLE_CALENDAR_REFRESH_TOKEN,
    grant_type: "refresh_token",
  });
  const result = await send(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(12000),
    cache: "no-store",
    redirect: "error",
  });
  const payload = await readJson(result);
  if (!result.ok || !payload.access_token) throw new Error("calendar_auth");
  cachedToken = { value: payload.access_token, expiresAt: Date.now() + Math.max(60, Number(payload.expires_in) || 3600) * 1000 };
  return cachedToken.value;
}

async function calendarFetch(env, send, path, init = {}) {
  const token = await accessToken(env, send);
  const result = await send(CALENDAR_ROOT + path, {
    ...init,
    headers: { Authorization: "Bearer " + token, ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers },
    signal: AbortSignal.timeout(12000),
    cache: "no-store",
    redirect: "error",
  });
  return { result, payload: await readJson(result) };
}

export async function listBusy(env, send, timeMin, timeMax) {
  if (calendarMocked(env) && !calendarConfigured(env)) return [];
  const id = env.GOOGLE_CALENDAR_ID || "primary";
  const { result, payload } = await calendarFetch(env, send, "/freeBusy", {
    method: "POST",
    body: JSON.stringify({ timeMin, timeMax, timeZone: CLINIC_TIMEZONE, items: [{ id }] }),
  });
  if (!result.ok) throw new Error("calendar_freebusy");
  const calendar = payload.calendars?.[id] || payload.calendars?.primary;
  if (!calendar || calendar.errors?.length) throw new Error("calendar_freebusy");
  return (calendar.busy || []).map(range => ({ start: range.start, end: range.end }));
}

function meetLink(event) {
  if (event?.hangoutLink) return event.hangoutLink;
  const video = event?.conferenceData?.entryPoints?.find(point => point.entryPointType === "video" && point.uri);
  return video?.uri || "";
}

async function waitForMeet(env, send, eventId, event) {
  let current = event;
  for (let attempt = 0; attempt < 6; attempt++) {
    const link = meetLink(current);
    if (link) return { event: current, meetUrl: link };
    await new Promise(resolve => setTimeout(resolve, 400));
    const fetched = await calendarFetch(env, send, `/calendars/${calendarId(env)}/events/${encodeURIComponent(eventId)}?conferenceDataVersion=1`);
    if (fetched.result.ok) current = fetched.payload;
  }
  return { event: current, meetUrl: meetLink(current) };
}

export async function createCallEvent(env, send, booking) {
  if (calendarMocked(env) && !calendarConfigured(env)) {
    return { eventId: "test-" + booking.id.slice(0, 12), meetUrl: "https://meet.google.com/medtours-test" };
  }
  const body = {
    id: booking.id,
    summary: "Medtours call: " + booking.name,
    description: [
      "Scheduled from medtoursin.com",
      "Guest or companion: " + booking.role,
      "Country: " + booking.country,
      "Phone / WhatsApp: " + booking.phone,
      "Care needed: " + (booking.care || "—"),
      "",
      booking.message || "No further details were added.",
    ].join("\n"),
    start: { dateTime: booking.slotStart, timeZone: CLINIC_TIMEZONE },
    end: { dateTime: booking.slotEnd, timeZone: CLINIC_TIMEZONE },
    attendees: [{ email: booking.email, displayName: booking.name }],
    conferenceData: { createRequest: { requestId: booking.id, conferenceSolutionKey: { type: "hangoutsMeet" } } },
    reminders: { useDefault: true },
  };
  const created = await calendarFetch(env, send, `/calendars/${calendarId(env)}/events?conferenceDataVersion=1&sendUpdates=all`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  let event = created.payload;
  if (created.result.status === 409) {
    const existing = await calendarFetch(env, send, `/calendars/${calendarId(env)}/events/${encodeURIComponent(booking.id)}?conferenceDataVersion=1`);
    if (!existing.result.ok) throw new Error("calendar_insert");
    event = existing.payload;
  } else if (!created.result.ok) {
    throw new Error("calendar_insert");
  }
  const ready = await waitForMeet(env, send, event.id || booking.id, event);
  if (!ready.meetUrl) throw new Error("calendar_meet");
  return { eventId: ready.event.id || booking.id, meetUrl: ready.meetUrl };
}

export async function deleteCallEvent(env, send, eventId) {
  if (!eventId || (calendarMocked(env) && !calendarConfigured(env))) return;
  try {
    await calendarFetch(env, send, `/calendars/${calendarId(env)}/events/${encodeURIComponent(eventId)}?sendUpdates=all`, { method: "DELETE" });
  } catch {
    console.warn(JSON.stringify({ event: "calendar_delete_failed" }));
  }
}

export function resetCalendarTokenCache() {
  cachedToken = { value: "", expiresAt: 0 };
}
