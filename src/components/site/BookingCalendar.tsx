"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const MONTHS = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, "0"));
const YEAR_SPAN = 10;

function daysInMonth(month: string) {
  const [year, mon] = month.split("-").map(Number);
  return new Date(Date.UTC(year, mon, 0)).getUTCDate();
}

function zonedWeekdayMondayFirst(dateKey: string, timeZone: string) {
  for (let hour = 0; hour < 24; hour++) {
    const instant = new Date(`${dateKey}T${String(hour).padStart(2, "0")}:00:00Z`);
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
      timeZone, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(instant).filter(part => part.type !== "literal").map(part => [part.type, part.value]));
    if (`${parts.year}-${parts.month}-${parts.day}` !== dateKey) continue;
    return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(parts.weekday);
  }
  return 0;
}

function monthName(month: string) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "long" }).format(new Date(`${month}-15T00:00:00Z`));
}

function dateLabel(dateKey: string, timeZone: string) {
  if (!dateKey) return "Choose a date";
  for (let hour = 0; hour < 24; hour++) {
    const instant = new Date(`${dateKey}T${String(hour).padStart(2, "0")}:00:00Z`);
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
      timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(instant).filter(part => part.type !== "literal").map(part => [part.type, part.value]));
    if (`${parts.year}-${parts.month}-${parts.day}` !== dateKey) continue;
    return new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(instant);
  }
  return dateKey;
}

export function BookingCalendar({
  id, month, minMonth, selectedDate, availableDates, timeZone, today, ready, onMonthChange, onSelectDate,
}: {
  id?: string;
  month: string;
  minMonth: string;
  selectedDate: string;
  availableDates: Set<string>;
  timeZone: string;
  today: string;
  ready: boolean;
  onMonthChange: (month: string) => void;
  onSelectDate: (date: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [above, setAbove] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const popupId = useId();
  const year = month.slice(0, 4);
  const monthNumber = month.slice(5);
  const minYear = Number(minMonth.slice(0, 4));
  const years = Array.from({ length: YEAR_SPAN + 1 }, (_, index) => String(minYear + index));
  const firstWeekday = zonedWeekdayMondayFirst(`${month}-01`, timeZone);
  const cells = [
    ...Array.from({ length: firstWeekday }, () => ""),
    ...Array.from({ length: daysInMonth(month) }, (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`),
  ];

  useLayoutEffect(() => {
    if (!open) {
      setAbove(false);
      return;
    }
    const trigger = root.current?.querySelector<HTMLElement>(".cal-trigger");
    const pop = root.current?.querySelector<HTMLElement>(".cal-pop");
    if (!trigger || !pop) return;
    const clip = trigger.closest("dialog") ?? document.documentElement;
    const clipRect = clip.getBoundingClientRect();
    const triggerRect = trigger.getBoundingClientRect();
    const needed = pop.offsetHeight + 6;
    const spaceBelow = clipRect.bottom - triggerRect.bottom;
    const spaceAbove = triggerRect.top - clipRect.top;
    setAbove(spaceBelow < needed && spaceAbove > spaceBelow);
    const frame = requestAnimationFrame(() => {
      root.current?.querySelector(".cal-pop")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
  }, [open, month]);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: MouseEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function chooseMonth(nextYear: string, nextMonth: string) {
    const next = `${nextYear}-${nextMonth}`;
    onMonthChange(next < minMonth ? minMonth : next);
  }

  return (
    <div className="cal" ref={root}>
      <button type="button" id={id} className="cal-trigger" aria-haspopup="dialog" aria-expanded={open} aria-controls={popupId}
        onClick={() => setOpen(value => !value)}>
        {dateLabel(selectedDate, timeZone)}
      </button>
      {open && (
        <div className={`cal-pop${above ? " is-above" : ""}`} id={popupId} role="dialog" aria-label="Choose a date">
          <div className="cal-nav">
            <label>
              <span className="sr-only">Month</span>
              <select value={monthNumber} onChange={event => chooseMonth(year, event.target.value)}>
                {MONTHS.map(value => (
                  <option key={value} value={value} disabled={`${year}-${value}` < minMonth}>{monthName(`2026-${value}`)}</option>
                ))}
              </select>
            </label>
            <label>
              <span className="sr-only">Year</span>
              <select value={year} onChange={event => chooseMonth(event.target.value, monthNumber)}>
                {years.map(value => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
          </div>
          <div className="cal-week" aria-hidden="true">
            {WEEKDAYS.map(day => <span key={day}>{day}</span>)}
          </div>
          <div className="cal-grid" role="group" aria-label="Days">
            {cells.map((dateKey, index) => {
              if (!dateKey) return <span key={`empty-${index}`} className="cal-empty" />;
              const selectable = !ready || availableDates.has(dateKey);
              const selected = dateKey === selectedDate;
              return (
                <button key={dateKey} type="button"
                  className={`cal-day${selected ? " is-selected" : ""}${dateKey === today ? " is-today" : ""}`}
                  disabled={!selectable} aria-pressed={selected} aria-label={dateKey}
                  onClick={() => { onSelectDate(dateKey); setOpen(false); }}>
                  {Number(dateKey.slice(8))}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
