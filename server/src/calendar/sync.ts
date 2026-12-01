import { getConfig } from "../config";
import { formatRange } from "../domain/dates";
import { portionLabel, type Portion } from "../domain/hours";
import { serviceAccountAccessToken } from "../google/serviceAccount";

export type CalendarSyncResult = {
  status: "disabled" | "synced" | "removed" | "misconfigured" | "error";
  eventId: string | null;
  detail?: string;
};

/**
 * Writes an all-day event on the employee's primary calendar.
 * Requires domain-wide delegation. When the flag is off, approval still succeeds
 * and the request is marked disabled so payroll is not blocked on calendar setup.
 */
export async function syncApprovedTimeOff(input: {
  employeeEmail: string;
  employeeName: string;
  leaveType: string;
  startDate: string;
  endDate: string;
  portion: Portion;
  hours: number;
  requestId: string;
}): Promise<CalendarSyncResult> {
  const config = getConfig();
  if (!config.calendarSync) {
    return { status: "disabled", eventId: null };
  }
  if (!config.calendarServiceAccountEmail || !config.calendarPrivateKey) {
    return {
      status: "misconfigured",
      eventId: null,
      detail: "GOOGLE_CALENDAR_SYNC is true but the service account is not set.",
    };
  }
  try {
    const accessToken = await serviceAccountAccessToken({
      clientEmail: config.calendarServiceAccountEmail,
      privateKey: config.calendarPrivateKey,
      scope: "https://www.googleapis.com/auth/calendar.events",
      subject: input.employeeEmail,
    });
    const exclusiveEnd = nextDate(input.endDate);
    const response = await fetch("https://www.googleapis.com/calendar/v3/calendars/primary/events", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        summary: `${input.leaveType} — ${input.employeeName}`,
        description: `${portionLabel(input.portion)} · ${input.hours} hours · ${formatRange(input.startDate, input.endDate)}\nSTI Time Off request ${input.requestId}`,
        start: { date: input.startDate },
        end: { date: exclusiveEnd },
        transparency: "opaque",
      }),
    });
    const data = (await response.json()) as { id?: string; error?: { message?: string } };
    if (!response.ok || !data.id) {
      return { status: "error", eventId: null, detail: data.error?.message || `Calendar HTTP ${response.status}` };
    }
    return { status: "synced", eventId: data.id };
  } catch (error) {
    return { status: "error", eventId: null, detail: error instanceof Error ? error.message : "Calendar sync failed" };
  }
}

export async function removeCalendarEvent(input: {
  employeeEmail: string;
  eventId: string;
}): Promise<CalendarSyncResult> {
  const config = getConfig();
  if (!config.calendarSync) return { status: "disabled", eventId: input.eventId };
  if (!config.calendarServiceAccountEmail || !config.calendarPrivateKey) {
    return { status: "misconfigured", eventId: input.eventId };
  }
  try {
    const accessToken = await serviceAccountAccessToken({
      clientEmail: config.calendarServiceAccountEmail,
      privateKey: config.calendarPrivateKey,
      scope: "https://www.googleapis.com/auth/calendar.events",
      subject: input.employeeEmail,
    });
    const response = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(input.eventId)}`,
      { method: "DELETE", headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!response.ok && response.status !== 404 && response.status !== 410) {
      return { status: "error", eventId: input.eventId, detail: `Calendar delete HTTP ${response.status}` };
    }
    return { status: "removed", eventId: null };
  } catch (error) {
    return { status: "error", eventId: input.eventId, detail: error instanceof Error ? error.message : "Calendar delete failed" };
  }
}

function nextDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${mm}-${dd}`;
}
