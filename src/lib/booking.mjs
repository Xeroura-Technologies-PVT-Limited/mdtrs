/** One-hour call slots on the Medtours calendar, in India Standard Time. */

export const CLINIC_TIMEZONE = "Asia/Kolkata";
export const SLOT_MINUTES = 60;
export const OPEN_HOUR = 9;
export const CLOSE_HOUR = 21;
export const MIN_NOTICE_MS = 4 * 60 * 60 * 1000;
export const MAX_DAYS_AHEAD = 21;

const iso = value => new Date(value).toISOString();

function clinicParts(date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: CLINIC_TIMEZONE, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(date).filter(part => part.type !== "literal").map(part => [part.type, part.value]));
  return parts;
}

function clinicDateKey(date) {
  const parts = clinicParts(date);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function slotStartIso(dateKey, hour) {
  return new Date(`${dateKey}T${String(hour).padStart(2, "0")}:00:00+05:30`).toISOString();
}

function nextClinicDate(dateKey) {
  return clinicDateKey(new Date(new Date(`${dateKey}T12:00:00+05:30`).getTime() + 24 * 60 * 60 * 1000));
}

function visitorDateKey(start, timeZone) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(start));
}

export function slotEndIso(start) {
  return new Date(new Date(start).getTime() + SLOT_MINUTES * 60 * 1000).toISOString();
}

export function isValidTimeZone(value) {
  if (!value || typeof value !== "string" || value.length > 80) return false;
  try {
    Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function isMonthKey(value) {
  return typeof value === "string" && /^\d{4}-\d{2}$/.test(value) && Number(value.slice(5)) >= 1 && Number(value.slice(5)) <= 12;
}

export function overlaps(start, end, busy) {
  const from = new Date(start).getTime();
  const to = new Date(end).getTime();
  return busy.some(range => from < new Date(range.end).getTime() && to > new Date(range.start).getTime());
}

function clinicSlotsOnDay(dateKey, now) {
  const slots = [];
  const earliest = now.getTime() + MIN_NOTICE_MS;
  for (let hour = OPEN_HOUR; hour < CLOSE_HOUR; hour++) {
    const start = slotStartIso(dateKey, hour);
    if (new Date(start).getTime() < earliest) continue;
    slots.push({ start, end: slotEndIso(start) });
  }
  return slots;
}

function clinicSlotsBetween(fromKey, toKey, now) {
  const slots = [];
  for (let dateKey = fromKey; dateKey <= toKey; dateKey = nextClinicDate(dateKey)) {
    slots.push(...clinicSlotsOnDay(dateKey, now));
  }
  return slots;
}

/** Near-term clinic slots, used by tests and as a default listing window. */
export function candidateSlots(now = new Date()) {
  const fromKey = clinicDateKey(now);
  const toKey = clinicDateKey(new Date(now.getTime() + (MAX_DAYS_AHEAD + 1) * 24 * 60 * 60 * 1000));
  const latest = now.getTime() + MAX_DAYS_AHEAD * 24 * 60 * 60 * 1000;
  return clinicSlotsBetween(fromKey, toKey, now).filter(slot => new Date(slot.start).getTime() <= latest);
}

export function availableSlots(now = new Date()) {
  return candidateSlots(now);
}

export function slotsForVisitorMonth(month, timeZone = CLINIC_TIMEZONE, now = new Date()) {
  if (!isMonthKey(month) || !isValidTimeZone(timeZone)) return [];
  const [year, mon] = month.split("-").map(Number);
  const fromKey = clinicDateKey(new Date(Date.UTC(year, mon - 1, 1) - 2 * 24 * 60 * 60 * 1000));
  const toKey = clinicDateKey(new Date(Date.UTC(year, mon, 1) + 2 * 24 * 60 * 60 * 1000));
  return clinicSlotsBetween(fromKey, toKey, now).filter(slot => visitorDateKey(slot.start, timeZone).startsWith(month));
}

export function findSlot(start, now = new Date()) {
  const startDate = new Date(start);
  if (Number.isNaN(startDate.getTime())) return null;
  const parts = clinicParts(startDate);
  if (parts.minute !== "00" || parts.second !== "00") return null;
  const hour = Number(parts.hour);
  if (hour < OPEN_HOUR || hour >= CLOSE_HOUR) return null;
  if (startDate.getTime() < now.getTime() + MIN_NOTICE_MS) return null;
  const startIso = iso(startDate);
  return { start: startIso, end: slotEndIso(startIso) };
}

export function formatSlot(start, timeZone = CLINIC_TIMEZONE) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone, weekday: "short", day: "numeric", month: "short", year: "numeric",
    hour: "numeric", minute: "2-digit", hourCycle: "h23", timeZoneName: "short",
  }).format(new Date(start));
}

function calendarStamp(value) {
  return new Date(value).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

/**
 * Google Calendar template link that lets someone save this call to their own calendar.
 * @param {{ title: string, start: string, end?: string, details?: string, location?: string }} event
 */
export function googleCalendarUrl({ title, start, end, details = "", location = "" }) {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    dates: `${calendarStamp(start)}/${calendarStamp(end || slotEndIso(start))}`,
  });
  if (details) params.set("details", details);
  if (location) params.set("location", location);
  return "https://calendar.google.com/calendar/render?" + params.toString();
}

export function groupSlotsByDate(slots, timeZone = CLINIC_TIMEZONE) {
  const groups = [];
  const index = new Map();
  for (const slot of slots) {
    const key = visitorDateKey(slot.start, timeZone);
    if (!index.has(key)) {
      const label = new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", day: "numeric", month: "short" }).format(new Date(slot.start));
      const group = { date: key, label, slots: [] };
      index.set(key, group);
      groups.push(group);
    }
    index.get(key).slots.push(slot);
  }
  return groups;
}

export function clinicDayKey(date = new Date()) {
  return clinicDateKey(date);
}

export function visitorMonthKey(date = new Date(), timeZone = CLINIC_TIMEZONE) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit" }).format(date);
}
