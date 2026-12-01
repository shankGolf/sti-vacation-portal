import { eachDate, formatLong, isWeekend, yearOf } from "./dates";
import { round2 } from "./accrual";

export type Portion = "full" | "half_am" | "half_pm";

export type HoursResult = {
  hours: number;
  businessDays: number;
  dates: string[];
  holidayDates: string[];
  hoursByYear: Record<number, number>;
  warnings: string[];
  errors: string[];
};

const MAX_SPAN = 62;

export function calculateRequestHours(input: {
  startDate: string;
  endDate: string;
  portion: Portion;
  hoursPerDay: number;
  holidays: string[];
  hoursOverride?: number | null;
}): HoursResult {
  const warnings: string[] = [];
  const errors: string[] = [];

  if (input.endDate < input.startDate) {
    return empty("The end date is before the start date.");
  }

  const span = eachDate(input.startDate, input.endDate);
  if (span.length > MAX_SPAN) {
    return empty(`Requests can cover at most ${MAX_SPAN} calendar days. Split a longer absence.`);
  }

  const holidaySet = new Set(input.holidays);
  const holidayDates = span.filter((day) => holidaySet.has(day) && !isWeekend(day));
  const dates = span.filter((day) => !isWeekend(day) && !holidaySet.has(day));

  if (holidayDates.length) {
    warnings.push(
      holidayDates.length === 1
        ? `${formatLong(holidayDates[0])} is a company holiday and is not counted.`
        : `${holidayDates.length} company holidays in this range are not counted.`,
    );
  }
  if (input.portion !== "full" && dates.length > 1) {
    warnings.push("The half-day portion applies to every workday in the range.");
  }
  if (dates.length === 0) {
    errors.push("That range has no workdays.");
  }

  const perDay = input.portion === "full" ? input.hoursPerDay : input.hoursPerDay / 2;
  let hours = round2(dates.length * perDay);
  let hoursByYear = splitByYear(dates, perDay);

  if (input.hoursOverride != null && !Number.isNaN(input.hoursOverride)) {
    if (input.hoursOverride <= 0) {
      errors.push("Hours must be greater than zero.");
    } else {
      const override = round2(input.hoursOverride);
      if (override !== hours) {
        warnings.push("Hours were entered by hand instead of using the workday count.");
      }
      hours = override;
      hoursByYear = distributeOverride(dates, override);
    }
  }

  if (dates.length > 10) {
    warnings.push("This request is longer than two weeks. Confirm the dates before sending it.");
  }

  return {
    hours: errors.length ? 0 : hours,
    businessDays: dates.length,
    dates,
    holidayDates,
    hoursByYear: errors.length ? {} : hoursByYear,
    warnings,
    errors,
  };
}

function splitByYear(dates: string[], perDay: number): Record<number, number> {
  const out: Record<number, number> = {};
  for (const day of dates) {
    const year = yearOf(day);
    out[year] = round2((out[year] ?? 0) + perDay);
  }
  return out;
}

function distributeOverride(dates: string[], hours: number): Record<number, number> {
  if (dates.length === 0) return {};
  const counts = new Map<number, number>();
  for (const day of dates) {
    const year = yearOf(day);
    counts.set(year, (counts.get(year) ?? 0) + 1);
  }
  const years = [...counts.keys()];
  const out: Record<number, number> = {};
  let remaining = hours;
  years.forEach((year, index) => {
    if (index === years.length - 1) {
      out[year] = round2(remaining);
      return;
    }
    const share = round2((hours * (counts.get(year) ?? 0)) / dates.length);
    out[year] = share;
    remaining = round2(remaining - share);
  });
  return out;
}

function empty(error: string): HoursResult {
  return {
    hours: 0,
    businessDays: 0,
    dates: [],
    holidayDates: [],
    hoursByYear: {},
    warnings: [],
    errors: [error],
  };
}

export function portionLabel(portion: Portion): string {
  if (portion === "half_am") return "Morning half day";
  if (portion === "half_pm") return "Afternoon half day";
  return "Full day";
}
