import type { Portion, Role } from "./types";

export function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function isoDate(y: number, m: number, d: number): string {
  return `${y}-${pad(m)}-${pad(d)}`;
}

export function parseISODate(value: string): { y: number; m: number; d: number } {
  const [y, m, d] = value.split("-").map(Number);
  return { y, m, d };
}

export function addDays(value: string, days: number): string {
  const { y, m, d } = parseISODate(value);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return isoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function dayOfWeek(value: string): number {
  const { y, m, d } = parseISODate(value);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function todayISO(): string {
  const now = new Date();
  return isoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

const LONG = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

const MED = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

export function formatLong(value: string): string {
  const { y, m, d } = parseISODate(value);
  return LONG.format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatMed(value: string): string {
  const { y, m, d } = parseISODate(value);
  return MED.format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatRange(start: string, end: string): string {
  if (start === end) return formatLong(start);
  return `${formatMed(start)} – ${formatMed(end)}`;
}

export function formatWhen(value: string): string {
  const date = new Date(value);
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function hoursLabel(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0$/, "");
  return `${text} hrs`;
}

export function signedHours(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  const text = Number.isInteger(rounded) ? String(Math.abs(rounded)) : Math.abs(rounded).toFixed(2);
  if (rounded > 0) return `+${text}`;
  if (rounded < 0) return `−${text}`;
  return "0";
}

export function portionLabel(portion: Portion): string {
  if (portion === "half_am") return "Morning";
  if (portion === "half_pm") return "Afternoon";
  return "Full day";
}

export function roleLabel(role: Role): string {
  if (role === "hr_admin") return "HR admin";
  if (role === "manager") return "Manager";
  return "Employee";
}

export function statusLabel(status: string): string {
  if (status === "approved") return "Approved";
  if (status === "denied") return "Denied";
  if (status === "cancelled") return "Cancelled";
  return "Pending";
}

export function reasonLabel(reason: string): string {
  const labels: Record<string, string> = {
    carryover: "Carryover in",
    carry_out: "Carried to next year",
    accrual: "Accrual",
    usage: "Used",
    pending_hold: "Pending hold",
    pending_release: "Hold released",
    adjustment: "Adjustment",
    import: "Import",
    forfeiture: "Forfeited",
  };
  return labels[reason] ?? reason;
}

export function greeting(name: string, now = new Date()): string {
  const hour = now.getHours();
  const hello = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const first = name.split(" ")[0];
  return `${hello}, ${first}`;
}

export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
