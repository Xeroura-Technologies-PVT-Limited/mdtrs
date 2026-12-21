import assert from "node:assert/strict";
import test from "node:test";
import { availableSlots, candidateSlots, findSlot, googleCalendarUrl, groupSlotsByDate, slotsForVisitorMonth } from "../src/lib/booking.mjs";

test("clinic slots are one hour long on India time, every day of the week", () => {
  const now = new Date("2026-12-21T04:00:00.000Z"); // 09:30 IST Monday
  const slots = candidateSlots(now);
  assert.ok(slots.length > 0);
  const weekdays = new Set();
  for (const slot of slots) {
    assert.equal(new Date(slot.end).getTime() - new Date(slot.start).getTime(), 60 * 60 * 1000);
    const hour = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23" }).format(new Date(slot.start));
    assert.ok(Number(hour) >= 9 && Number(hour) < 21);
    weekdays.add(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", weekday: "short" }).format(new Date(slot.start)));
  }
  assert.ok(weekdays.has("Sat"));
  assert.ok(weekdays.has("Sun"));
});

test("the same clinic hour stays available for another booking", () => {
  const now = new Date("2026-12-21T04:00:00.000Z");
  const open = candidateSlots(now)[0];
  assert.equal(availableSlots(now).some(slot => slot.start === open.start), true);
  assert.equal(findSlot(open.start, now)?.start, open.start);
});

test("daily slots run from 09:00 to 20:00 India time", () => {
  const now = new Date("2026-12-21T04:00:00.000Z"); // 09:30 IST Monday
  const tuesday = candidateSlots(now).filter(slot =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(slot.start)) === "2026-12-22");
  const hours = tuesday.map(slot => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23" }).format(new Date(slot.start))));
  assert.deepEqual(hours, [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
});

test("a future weekend hour can be booked beyond the near-term listing", () => {
  const now = new Date("2026-12-21T04:00:00.000Z");
  const saturday = "2027-03-06T04:30:00.000Z"; // 10:00 IST Saturday
  assert.equal(findSlot(saturday, now)?.start, saturday);
  assert.equal(slotsForVisitorMonth("2027-03", "Asia/Kolkata", now).some(slot => slot.start === saturday), true);
});

test("Google Calendar links use UTC start and end times", () => {
  const url = new URL(googleCalendarUrl({
    title: "Medtours call",
    start: "2026-12-22T04:30:00.000Z",
    end: "2026-12-22T05:30:00.000Z",
    details: "Google Meet: https://meet.google.com/example",
    location: "https://meet.google.com/example",
  }));
  assert.equal(url.origin + url.pathname, "https://calendar.google.com/calendar/render");
  assert.equal(url.searchParams.get("action"), "TEMPLATE");
  assert.equal(url.searchParams.get("text"), "Medtours call");
  assert.equal(url.searchParams.get("dates"), "20261222T043000Z/20261222T053000Z");
  assert.equal(url.searchParams.get("location"), "https://meet.google.com/example");
});

test("slots group by the visitor time zone", () => {
  const now = new Date("2026-12-21T04:00:00.000Z");
  const groups = groupSlotsByDate(candidateSlots(now).slice(0, 3), "Africa/Nairobi");
  assert.ok(groups.length >= 1);
  assert.ok(groups[0].slots.length >= 1);
});
