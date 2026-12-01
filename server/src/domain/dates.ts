export function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function parseISODate(value: string): { y: number; m: number; d: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new Error(`Invalid date: ${value}`);
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw new Error(`Invalid date: ${value}`);
  }
  return { y, m, d };
}

export function isISODate(value: string): boolean {
  try {
    parseISODate(value);
    return true;
  } catch {
    return false;
  }
}

export function isoDate(y: number, m: number, d: number): string {
  return `${y}-${pad(m)}-${pad(d)}`;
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

export function yearOf(value: string): number {
  return parseISODate(value).y;
}

export function eachDate(start: string, end: string): string[] {
  if (end < start) return [];
  const out: string[] = [];
  for (let cursor = start; cursor <= end; cursor = addDays(cursor, 1)) {
    out.push(cursor);
    if (out.length > 400) break;
  }
  return out;
}

export function isWeekend(value: string): boolean {
  const dow = dayOfWeek(value);
  return dow === 0 || dow === 6;
}

export function todayISO(now = new Date()): string {
  return isoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

const LONG = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

export function formatLong(value: string): string {
  const { y, m, d } = parseISODate(value);
  return LONG.format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatRange(start: string, end: string): string {
  if (start === end) return formatLong(start);
  return `${formatLong(start)} – ${formatLong(end)}`;
}
