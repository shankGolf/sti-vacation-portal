import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { useDirectory } from "../directory";
import { MONTHS, WEEKDAYS, addDays, dayOfWeek, formatRange, hoursLabel, isoDate, parseISODate, portionLabel, todayISO } from "../format";
import type { CalendarEvent, Holiday } from "../types";

type Mode = "month" | "week";

export function CalendarPage() {
  const directory = useDirectory();
  const today = todayISO();
  const [cursor, setCursor] = useState(today);
  const [mode, setMode] = useState<Mode>("month");
  const [siteId, setSiteId] = useState("all");
  const [departmentId, setDepartmentId] = useState("all");
  const [status, setStatus] = useState("all");
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [selected, setSelected] = useState(today);
  const [error, setError] = useState<string | null>(null);

  const { y, m } = parseISODate(cursor);
  const range = useMemo(() => {
    if (mode === "week") {
      const start = addDays(cursor, -dayOfWeek(cursor));
      return { from: start, to: addDays(start, 6), days: Array.from({ length: 7 }, (_, index) => addDays(start, index)) };
    }
    const firstDow = dayOfWeek(isoDate(y, m, 1));
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const cells: Array<string | null> = [];
    for (let index = 0; index < firstDow; index += 1) cells.push(null);
    const days: string[] = [];
    for (let day = 1; day <= daysInMonth; day += 1) {
      const value = isoDate(y, m, day);
      cells.push(value);
      days.push(value);
    }
    while (cells.length % 7) cells.push(null);
    return { from: days[0], to: days[days.length - 1], days, cells };
  }, [cursor, mode, y, m]);

  useEffect(() => {
    document.title = "Calendar · STI Time Off";
  }, []);

  useEffect(() => {
    const params = new URLSearchParams({ from: range.from, to: range.to });
    if (siteId !== "all") params.set("siteId", siteId);
    if (departmentId !== "all") params.set("departmentId", departmentId);
    if (status !== "all") params.set("status", status);
    api<{ events: CalendarEvent[] }>(`/api/requests/calendar?${params.toString()}`)
      .then((result) => {
        setEvents(result.events);
        setError(null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load the calendar."));
  }, [range.from, range.to, siteId, departmentId, status]);

  function shift(direction: number) {
    if (mode === "week") setCursor(addDays(cursor, direction * 7));
    else {
      const nextMonth = m + direction;
      const date = new Date(Date.UTC(y, nextMonth - 1, 1));
      setCursor(isoDate(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
    }
  }

  const holidays = directory.holidays.filter((holiday) => {
    if (holiday.date < range.from || holiday.date > range.to) return false;
    if (holiday.siteId && siteId !== "all" && holiday.siteId !== siteId) return false;
    return true;
  });

  function eventsOn(day: string): CalendarEvent[] {
    return events.filter((event) => event.startDate <= day && event.endDate >= day);
  }

  function holidayOn(day: string): Holiday | undefined {
    return holidays.find((holiday) => holiday.date === day && (!holiday.siteId || siteId === "all" || holiday.siteId === siteId));
  }

  const selectedEvents = eventsOn(selected);

  return (
    <div>
      <div className="page-head">
        <div>
          <p className="kicker">Coverage</p>
          <h1>Team calendar</h1>
        </div>
        <div className="segment" style={{ width: 220 }}>
          <button type="button" aria-pressed={mode === "month"} onClick={() => setMode("month")}>
            Month
          </button>
          <button type="button" aria-pressed={mode === "week"} onClick={() => setMode("week")}>
            Week
          </button>
        </div>
      </div>
      <div className="filters">
        <select aria-label="Site" value={siteId} onChange={(event) => setSiteId(event.target.value)}>
          <option value="all">All sites and jobsites</option>
          {directory.sites.filter((site) => site.active).map((site) => (
            <option key={site.id} value={site.id}>
              {site.kind === "jobsite" ? "Jobsite · " : ""}
              {site.name}
            </option>
          ))}
        </select>
        <select aria-label="Department" value={departmentId} onChange={(event) => setDepartmentId(event.target.value)}>
          <option value="all">All departments</option>
          {directory.departments.filter((department) => department.active).map((department) => (
            <option key={department.id} value={department.id}>
              {department.name}
            </option>
          ))}
        </select>
        <select aria-label="Status" value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="all">Approved and pending</option>
          <option value="approved">Approved only</option>
          <option value="pending">Pending only</option>
        </select>
      </div>
      {error && <div className="banner bad">{error}</div>}
      <section className="card">
        <div className="cal-head">
          <button className="btn ghost" type="button" onClick={() => shift(-1)}>
            Back
          </button>
          <strong>{mode === "month" ? `${MONTHS[m - 1]} ${y}` : formatRange(range.from, range.to)}</strong>
          <div className="actions">
            <button className="btn ghost" type="button" onClick={() => { setCursor(today); setSelected(today); }}>
              Today
            </button>
            <button className="btn ghost" type="button" onClick={() => shift(1)}>
              Next
            </button>
          </div>
        </div>
        {mode === "month" && "cells" in range && (
          <>
            <div className="cal-grid">
              {WEEKDAYS.map((day) => (
                <div key={day} className="dow">
                  {day}
                </div>
              ))}
              {range.cells!.map((day, index) => {
                if (!day) return <div key={`e-${index}`} className="day empty" />;
                const dayEvents = eventsOn(day);
                const holiday = holidayOn(day);
                return (
                  <button
                    key={day}
                    type="button"
                    className={`day${day === today ? " today" : ""}${day === selected ? " selected" : ""}`}
                    onClick={() => setSelected(day)}
                  >
                    <span className="day-num">{Number(day.slice(-2))}</span>
                    {holiday && <span className="holiday-chip">{holiday.name}</span>}
                    {dayEvents.slice(0, 3).map((event) => (
                      <span
                        key={event.id}
                        className={`chip${event.status === "pending" ? " pending" : ""}`}
                        style={{ background: event.color, ["--accent" as string]: event.color }}
                        title={`${event.userName} · ${event.leaveType} · ${event.status}`}
                      >
                        {event.userName.split(" ")[0]} {event.leaveType}
                      </span>
                    ))}
                    {dayEvents.length > 3 && <span className="more">+{dayEvents.length - 3} more</span>}
                  </button>
                );
              })}
            </div>
          </>
        )}
        {mode === "week" && (
          <div className="week-grid">
            {range.days.map((day) => (
              <button key={day} type="button" className={`week-col${day === today ? " today" : ""}`} onClick={() => setSelected(day)}>
                <strong>
                  {WEEKDAYS[dayOfWeek(day)]} {Number(day.slice(-2))}
                </strong>
                {holidayOn(day) && <span className="holiday-chip">{holidayOn(day)?.name}</span>}
                {eventsOn(day).map((event) => (
                  <span
                    key={event.id}
                    className={`chip${event.status === "pending" ? " pending" : ""}`}
                    style={{ background: event.color, ["--accent" as string]: event.color }}
                  >
                    {event.userName} · {event.leaveType}
                  </span>
                ))}
              </button>
            ))}
          </div>
        )}
        <div className="legend">
          <span><span className="swatch" style={{ background: "#1D6A8A" }} /> Approved is solid</span>
          <span>Pending is dashed</span>
          {directory.leaveTypes.filter((type) => type.active).map((type) => (
            <span key={type.id}>
              <span className="swatch" style={{ background: type.color }} /> {type.name}
            </span>
          ))}
        </div>
      </section>
      <section className="card day-list">
        <h2>{formatRange(selected, selected)}</h2>
        {holidayOn(selected) && <div className="banner warn">{holidayOn(selected)?.name} is a company holiday.</div>}
        {selectedEvents.length === 0 && <p className="muted">Nobody in this view is off.</p>}
        <div className="stack">
          {selectedEvents.map((event) => (
            <div key={event.id} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              <div>
                <strong>{event.userName}</strong>
                <div className="muted">
                  {event.leaveType} · {portionLabel(event.portion)} · {hoursLabel(event.hours)} · {event.siteName}
                </div>
              </div>
              <span className={`pill ${event.status}`}>{event.status === "approved" ? "Approved" : "Pending"}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
