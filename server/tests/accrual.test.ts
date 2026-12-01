import { describe, expect, it } from "vitest";
import {
  accrualDelta,
  computeCarryover,
  expectedAccrualHours,
  grantWithCap,
  importDelta,
  periodsEarned,
  round2,
} from "../src/domain/accrual";
import { csvObjects, toCsv } from "../src/domain/csv";
import { calculateRequestHours } from "../src/domain/hours";

describe("accrual math", () => {
  it("rounds to cents", () => {
    expect(round2(4.62 * 24)).toBe(110.88);
  });

  it("grants the full amount when there is no cap", () => {
    expect(grantWithCap(10, 4.62, null)).toEqual({ granted: 4.62, forfeited: 0 });
  });

  it("forfeits the part of a grant that would pass the cap", () => {
    expect(grantWithCap(38, 4.62, 40)).toEqual({ granted: 2, forfeited: 2.62 });
  });

  it("forfeits an entire grant when the bank is already at the cap", () => {
    expect(grantWithCap(40, 4.62, 40)).toEqual({ granted: 0, forfeited: 4.62 });
  });

  it("does not treat a negative grant as time", () => {
    expect(grantWithCap(10, 0, 40)).toEqual({ granted: 0, forfeited: 0 });
  });

  it("carries unused time up to the cap and forfeits the rest", () => {
    expect(computeCarryover(50, 40)).toEqual({ carried: 40, forfeited: 10 });
    expect(computeCarryover(12, 40)).toEqual({ carried: 12, forfeited: 0 });
  });

  it("carries every unused hour when carryover is unlimited", () => {
    expect(computeCarryover(18.5, null)).toEqual({ carried: 18.5, forfeited: 0 });
  });

  it("does not carry a negative balance into the next year", () => {
    expect(computeCarryover(-6, 40)).toEqual({ carried: 0, forfeited: 0 });
  });

  it("counts biweekly grants inside the year, including a full 26-period year", () => {
    expect(periodsEarned({ cadence: "biweekly", year: 2026, asOf: "2026-01-02", anchorDate: "2026-01-02" })).toBe(1);
    expect(periodsEarned({ cadence: "biweekly", year: 2026, asOf: "2026-01-15", anchorDate: "2026-01-02" })).toBe(1);
    expect(periodsEarned({ cadence: "biweekly", year: 2026, asOf: "2026-01-16", anchorDate: "2026-01-02" })).toBe(2);
    expect(periodsEarned({ cadence: "biweekly", year: 2026, asOf: "2025-12-31", anchorDate: "2026-01-02" })).toBe(0);
    expect(periodsEarned({ cadence: "biweekly", year: 2026, asOf: "2026-12-01", anchorDate: "2026-01-02" })).toBe(24);
    expect(periodsEarned({ cadence: "biweekly", year: 2026, asOf: "2026-12-31", anchorDate: "2026-01-02" })).toBe(26);
    expect(
      expectedAccrualHours({
        cadence: "biweekly",
        year: 2026,
        asOf: "2026-12-01",
        hoursPerGrant: 4.62,
        anchorDate: "2026-01-02",
      }),
    ).toBe(110.88);
  });

  it("counts monthly, semimonthly, and annual grant dates", () => {
    expect(periodsEarned({ cadence: "monthly", year: 2026, asOf: "2026-12-01" })).toBe(12);
    expect(periodsEarned({ cadence: "semimonthly", year: 2026, asOf: "2026-03-15" })).toBe(6);
    expect(periodsEarned({ cadence: "semimonthly", year: 2026, asOf: "2026-03-14" })).toBe(5);
    expect(periodsEarned({ cadence: "annual", year: 2026, asOf: "2026-05-31", grantMonth: 6, grantDay: 1 })).toBe(0);
    expect(periodsEarned({ cadence: "annual", year: 2026, asOf: "2026-06-01", grantMonth: 6, grantDay: 1 })).toBe(1);
    expect(expectedAccrualHours({ cadence: "annual", year: 2026, asOf: "2026-06-01", hoursPerGrant: 40, grantMonth: 1, grantDay: 1 })).toBe(40);
  });

  it("posts only the hours not already accrued", () => {
    expect(accrualDelta(100, 110.88)).toBe(10.88);
    expect(accrualDelta(110.88, 110.88)).toBe(0);
    expect(accrualDelta(120, 110.88)).toBe(-9.12);
  });

  it("turns a target starting balance into a ledger delta", () => {
    expect(importDelta(10, 16)).toBe(6);
    expect(importDelta(16, 16)).toBe(0);
    expect(importDelta(20, 12.5)).toBe(-7.5);
  });
});

describe("request hours", () => {
  const holidays = ["2026-12-24", "2026-12-25", "2027-01-01"];

  it("counts weekdays and skips the weekend", () => {
    const result = calculateRequestHours({
      startDate: "2026-12-07",
      endDate: "2026-12-13",
      portion: "full",
      hoursPerDay: 8,
      holidays: [],
    });
    expect(result.errors).toEqual([]);
    expect(result.businessDays).toBe(5);
    expect(result.hours).toBe(40);
  });

  it("skips holidays and says so", () => {
    const result = calculateRequestHours({
      startDate: "2026-12-23",
      endDate: "2026-12-24",
      portion: "full",
      hoursPerDay: 8,
      holidays,
    });
    expect(result.businessDays).toBe(1);
    expect(result.hours).toBe(8);
    expect(result.holidayDates).toEqual(["2026-12-24"]);
    expect(result.warnings[0]).toMatch(/holiday/i);
  });

  it("uses half a day for morning or afternoon", () => {
    const result = calculateRequestHours({
      startDate: "2026-12-11",
      endDate: "2026-12-11",
      portion: "half_am",
      hoursPerDay: 8,
      holidays: [],
    });
    expect(result.hours).toBe(4);
    expect(result.businessDays).toBe(1);
  });

  it("splits a hand-entered total across years by workday", () => {
    const result = calculateRequestHours({
      startDate: "2026-12-31",
      endDate: "2027-01-04",
      portion: "full",
      hoursPerDay: 8,
      holidays,
      hoursOverride: 10,
    });
    expect(result.dates).toEqual(["2026-12-31", "2027-01-04"]);
    expect(result.hours).toBe(10);
    expect(result.hoursByYear).toEqual({ 2026: 5, 2027: 5 });
    expect(result.warnings.some((warning) => /hand/i.test(warning))).toBe(true);
  });

  it("rejects a range with no workdays", () => {
    const result = calculateRequestHours({
      startDate: "2026-12-05",
      endDate: "2026-12-05",
      portion: "full",
      hoursPerDay: 8,
      holidays: [],
    });
    expect(result.errors[0]).toMatch(/no workdays/i);
  });

  it("rejects an end date before the start", () => {
    const result = calculateRequestHours({
      startDate: "2026-12-10",
      endDate: "2026-12-09",
      portion: "full",
      hoursPerDay: 8,
      holidays: [],
    });
    expect(result.errors.length).toBe(1);
  });
});

describe("csv", () => {
  it("round-trips quotes and commas", () => {
    const csv = toCsv(
      ["email", "note"],
      [["cody.guidry@setxind.com", 'Family trip, "Lake Charles"']],
    );
    const rows = csvObjects(csv);
    expect(rows).toEqual([{ email: "cody.guidry@setxind.com", note: 'Family trip, "Lake Charles"' }]);
  });
});
