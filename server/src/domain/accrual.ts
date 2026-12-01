import { addDays, parseISODate, yearOf } from "./dates";

export type Cadence = "annual" | "monthly" | "semimonthly" | "biweekly";

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export type GrantResult = {
  granted: number;
  forfeited: number;
};

/**
 * Cap is the maximum unused bank (carry + accrual + adjustments − usage − forfeiture).
 * Pending requests do not make room under the cap. Usage does.
 * Hours that do not fit are forfeited rather than added to the bank.
 */
export function grantWithCap(
  currentBank: number,
  requestedGrant: number,
  capHours: number | null,
): GrantResult {
  const requested = round2(Math.max(0, requestedGrant));
  if (requested === 0) return { granted: 0, forfeited: 0 };
  if (capHours == null) return { granted: requested, forfeited: 0 };
  const room = round2(Math.max(0, capHours - currentBank));
  const granted = round2(Math.min(requested, room));
  return { granted, forfeited: round2(requested - granted) };
}

export type CarryoverResult = {
  carried: number;
  forfeited: number;
};

/**
 * Positive unused time moves forward. A null cap carries every unused hour.
 * A negative balance stays in the old year and does not reduce the new year.
 */
export function computeCarryover(endingAvailable: number, maxHours: number | null): CarryoverResult {
  const positive = round2(Math.max(0, endingAvailable));
  if (maxHours == null) return { carried: positive, forfeited: 0 };
  const cap = round2(Math.max(0, maxHours));
  const carried = round2(Math.min(positive, cap));
  return { carried, forfeited: round2(positive - carried) };
}

export function periodsEarned(input: {
  cadence: Cadence;
  year: number;
  asOf: string;
  anchorDate?: string | null;
  grantMonth?: number | null;
  grantDay?: number | null;
}): number {
  const yearStart = `${input.year}-01-01`;
  const yearEnd = `${input.year}-12-31`;
  if (input.asOf < yearStart) return 0;
  const asOf = input.asOf < yearEnd ? input.asOf : yearEnd;

  if (input.cadence === "annual") {
    const month = input.grantMonth ?? 1;
    const day = input.grantDay ?? 1;
    const { y } = parseISODate(`${input.year}-${String(month).padStart(2, "0")}-01`);
    const grantDate = safeDate(y, month, day);
    return asOf >= grantDate ? 1 : 0;
  }

  if (input.cadence === "monthly") {
    return parseISODate(asOf).m;
  }

  if (input.cadence === "semimonthly") {
    const { m, d } = parseISODate(asOf);
    return (m - 1) * 2 + (d >= 15 ? 2 : 1);
  }

  const anchor = input.anchorDate;
  if (!anchor) {
    throw new Error("Biweekly accrual needs an anchor date");
  }
  let cursor = anchor;
  if (cursor > yearStart) {
    while (cursor > yearStart) cursor = addDays(cursor, -14);
  }
  if (cursor < yearStart) {
    while (cursor < yearStart) cursor = addDays(cursor, 14);
  }
  let count = 0;
  while (cursor <= asOf && cursor <= yearEnd) {
    count += 1;
    cursor = addDays(cursor, 14);
    if (count > 40) break;
  }
  return count;
}

function safeDate(year: number, month: number, day: number): string {
  const dim = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const d = Math.min(Math.max(1, day), dim);
  return `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function expectedAccrualHours(input: {
  cadence: Cadence;
  year: number;
  asOf: string;
  hoursPerGrant: number;
  anchorDate?: string | null;
  grantMonth?: number | null;
  grantDay?: number | null;
}): number {
  const periods = periodsEarned(input);
  return round2(periods * input.hoursPerGrant);
}

export function accrualDelta(alreadyAccrued: number, expected: number): number {
  return round2(expected - alreadyAccrued);
}

export function importDelta(currentAvailable: number, targetAvailable: number): number {
  return round2(targetAvailable - currentAvailable);
}

export function yearOfDate(value: string): number {
  return yearOf(value);
}
