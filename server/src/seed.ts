import { createHash, randomBytes } from "crypto";
import { getConfig } from "./config";
import { getPool } from "./db";
import { expectedAccrualHours, grantWithCap, type Cadence } from "./domain/accrual";
import { calculateRequestHours, type Portion } from "./domain/hours";
import { approvalEmail } from "./email/templates";
import { migrate } from "./migrate";
import { insertLedger } from "./services/balances";
import { getBalance } from "./services/balances";

const AS_OF = "2026-12-01";
const YEAR = 2026;

const SITES: Array<[string, string, "site" | "jobsite", string, string]> = [
  ["Beaumont Headquarters", "BMT-HQ", "site", "Beaumont", "4100 North Fourth Street"],
  ["Beaumont Fabrication Shop", "BMT-FAB", "site", "Beaumont", "8200 College Street"],
  ["Port Arthur Yard", "PA-YARD", "site", "Port Arthur", "2200 Houston Avenue"],
  ["Orange Service Center", "ORG", "site", "Orange", "1504 Strickland Drive"],
  ["Nederland Maintenance", "NED", "site", "Nederland", "310 Twin City Highway"],
  ["Bridge City Field Office", "BCR", "site", "Bridge City", "90 West Roundbunch Road"],
  ["Vidor Warehouse", "VID", "site", "Vidor", "1450 North Main Street"],
  ["Lumberton Shop", "LUM", "site", "Lumberton", "220 South Main Street"],
  ["Silsbee Yard", "SIL", "site", "Silsbee", "870 Highway 96 South"],
  ["Winnie Station", "WIN", "site", "Winnie", "140 Broadway Avenue"],
  ["Sour Lake", "SOL", "site", "Sour Lake", "420 Highway 105 West"],
  ["Anahuac", "ANA", "site", "Anahuac", "510 Miller Street"],
  ["Motiva Crude Expansion", "JOB-MOT", "jobsite", "Port Arthur", "Motiva Port Arthur Refinery"],
  ["ExxonMobil Beaumont Complex", "JOB-XOM", "jobsite", "Beaumont", "ExxonMobil Beaumont Complex"],
  ["Golden Pass LNG", "JOB-GP", "jobsite", "Sabine Pass", "Golden Pass LNG Terminal"],
];

const DEPARTMENTS: Array<[string, string]> = [
  ["Operations", "OPS"],
  ["Field Services", "FLD"],
  ["Fabrication", "FAB"],
  ["Maintenance", "MNT"],
  ["Safety", "SAF"],
  ["Warehouse", "WHS"],
  ["Administration", "ADM"],
  ["Human Resources", "HR"],
  ["Information Technology", "IT"],
  ["Accounting", "ACC"],
];

const LEAVE_TYPES = [
  { code: "VAC", name: "Vacation", paid: true, balance: true, color: "#1D6A8A", sort: 1 },
  { code: "SICK", name: "Sick", paid: true, balance: true, color: "#8C4A3A", sort: 2 },
  { code: "PER", name: "Personal", paid: true, balance: true, color: "#3E6B4F", sort: 3 },
  { code: "FLT", name: "Floating holiday", paid: true, balance: true, color: "#1F6B63", sort: 4 },
  { code: "UNP", name: "Unpaid", paid: false, balance: false, color: "#5C6570", sort: 5 },
  { code: "BEREAV", name: "Bereavement", paid: true, balance: false, color: "#4A4468", sort: 6 },
  { code: "JURY", name: "Jury duty", paid: true, balance: false, color: "#8A6A1D", sort: 7 },
];

type Person = {
  email: string;
  name: string;
  role: "employee" | "manager" | "hr_admin";
  site: string;
  dept: string;
  number: string;
  manager?: string;
  phone?: string;
  vacationCarry: number;
};

const PEOPLE: Person[] = [
  { email: "shane.trahan@setxind.com", name: "Shane Trahan", role: "hr_admin", site: "BMT-HQ", dept: "IT", number: "E-1001", phone: "409-555-0101", vacationCarry: 40 },
  { email: "patricia.nguyen@setxind.com", name: "Patricia Nguyen", role: "hr_admin", site: "BMT-HQ", dept: "HR", number: "E-1008", manager: "shane.trahan@setxind.com", phone: "409-555-0108", vacationCarry: 24 },
  { email: "renee.miller@setxind.com", name: "Renee Miller", role: "manager", site: "BMT-HQ", dept: "OPS", number: "E-1010", manager: "shane.trahan@setxind.com", phone: "409-555-0110", vacationCarry: 32 },
  { email: "james.boudreaux@setxind.com", name: "James Boudreaux", role: "manager", site: "BMT-HQ", dept: "OPS", number: "E-1022", manager: "renee.miller@setxind.com", phone: "409-555-0122", vacationCarry: 16 },
  { email: "dana.hebert@setxind.com", name: "Dana Hebert", role: "manager", site: "PA-YARD", dept: "FLD", number: "E-1030", manager: "renee.miller@setxind.com", phone: "409-555-0130", vacationCarry: 24 },
  { email: "luis.ramirez@setxind.com", name: "Luis Ramirez", role: "manager", site: "BMT-FAB", dept: "FAB", number: "E-1040", manager: "renee.miller@setxind.com", phone: "409-555-0140", vacationCarry: 8 },
  { email: "camille.brooks@setxind.com", name: "Camille Brooks", role: "manager", site: "BMT-HQ", dept: "SAF", number: "E-1050", manager: "renee.miller@setxind.com", phone: "409-555-0150", vacationCarry: 16 },
  { email: "cody.guidry@setxind.com", name: "Cody Guidry", role: "employee", site: "BMT-HQ", dept: "OPS", number: "E-1104", manager: "james.boudreaux@setxind.com", phone: "409-555-0142", vacationCarry: 24 },
  { email: "megan.arceneaux@setxind.com", name: "Megan Arceneaux", role: "employee", site: "BMT-HQ", dept: "OPS", number: "E-1108", manager: "james.boudreaux@setxind.com", phone: "409-555-0148", vacationCarry: 40 },
  { email: "tyler.broussard@setxind.com", name: "Tyler Broussard", role: "employee", site: "BMT-HQ", dept: "OPS", number: "E-1112", manager: "james.boudreaux@setxind.com", phone: "409-555-0152", vacationCarry: 16 },
  { email: "ashley.chen@setxind.com", name: "Ashley Chen", role: "employee", site: "BMT-HQ", dept: "OPS", number: "E-1116", manager: "james.boudreaux@setxind.com", phone: "409-555-0156", vacationCarry: 8 },
  { email: "robert.landry@setxind.com", name: "Robert Landry", role: "employee", site: "BMT-HQ", dept: "OPS", number: "E-1120", manager: "james.boudreaux@setxind.com", phone: "409-555-0160", vacationCarry: 32 },
  { email: "marcus.washington@setxind.com", name: "Marcus Washington", role: "employee", site: "JOB-MOT", dept: "FLD", number: "E-1202", manager: "dana.hebert@setxind.com", phone: "409-555-0202", vacationCarry: 16 },
  { email: "haley.fontenot@setxind.com", name: "Haley Fontenot", role: "employee", site: "JOB-XOM", dept: "FLD", number: "E-1206", manager: "dana.hebert@setxind.com", phone: "409-555-0206", vacationCarry: 24 },
  { email: "jose.martinez@setxind.com", name: "Jose Martinez", role: "employee", site: "JOB-GP", dept: "FLD", number: "E-1210", manager: "dana.hebert@setxind.com", phone: "409-555-0210", vacationCarry: 8 },
  { email: "brandon.thibodeaux@setxind.com", name: "Brandon Thibodeaux", role: "employee", site: "PA-YARD", dept: "FLD", number: "E-1214", manager: "dana.hebert@setxind.com", phone: "409-555-0214", vacationCarry: 16 },
  { email: "kevin.nguyen@setxind.com", name: "Kevin Nguyen", role: "employee", site: "BMT-FAB", dept: "FAB", number: "E-1302", manager: "luis.ramirez@setxind.com", phone: "409-555-0302", vacationCarry: 24 },
  { email: "sarah.wilcox@setxind.com", name: "Sarah Wilcox", role: "employee", site: "BMT-FAB", dept: "FAB", number: "E-1306", manager: "luis.ramirez@setxind.com", phone: "409-555-0306", vacationCarry: 16 },
  { email: "devin.carter@setxind.com", name: "Devin Carter", role: "employee", site: "BMT-FAB", dept: "FAB", number: "E-1310", manager: "luis.ramirez@setxind.com", phone: "409-555-0310", vacationCarry: 8 },
  { email: "nina.patel@setxind.com", name: "Nina Patel", role: "employee", site: "BMT-HQ", dept: "SAF", number: "E-1404", manager: "camille.brooks@setxind.com", phone: "409-555-0404", vacationCarry: 16 },
  { email: "owen.clark@setxind.com", name: "Owen Clark", role: "employee", site: "VID", dept: "WHS", number: "E-1502", manager: "renee.miller@setxind.com", phone: "409-555-0502", vacationCarry: 24 },
  { email: "paul.duhon@setxind.com", name: "Paul Duhon", role: "employee", site: "NED", dept: "MNT", number: "E-1608", manager: "luis.ramirez@setxind.com", phone: "409-555-0608", vacationCarry: 16 },
  { email: "emily.frost@setxind.com", name: "Emily Frost", role: "employee", site: "BMT-HQ", dept: "ACC", number: "E-1702", manager: "patricia.nguyen@setxind.com", phone: "409-555-0702", vacationCarry: 16 },
];

type SeedRequest = {
  email: string;
  code: string;
  start: string;
  end: string;
  portion: Portion;
  status: "pending" | "approved" | "denied";
  note: string;
  decisionNote?: string;
  decider?: string;
};

const REQUESTS: SeedRequest[] = [
  { email: "cody.guidry@setxind.com", code: "VAC", start: "2026-10-12", end: "2026-10-16", portion: "full", status: "approved", note: "Deer season week. Megan is covering the rounds.", decider: "james.boudreaux@setxind.com" },
  { email: "cody.guidry@setxind.com", code: "VAC", start: "2026-11-02", end: "2026-11-03", portion: "full", status: "denied", note: "Wanted Monday and Tuesday off.", decisionNote: "We need you on the crude unit turnaround that week.", decider: "james.boudreaux@setxind.com" },
  { email: "megan.arceneaux@setxind.com", code: "VAC", start: "2026-08-03", end: "2026-08-07", portion: "full", status: "approved", note: "Beach week, planned since spring.", decider: "james.boudreaux@setxind.com" },
  { email: "james.boudreaux@setxind.com", code: "PER", start: "2026-11-25", end: "2026-11-25", portion: "half_pm", status: "approved", note: "School conference in the afternoon.", decider: "renee.miller@setxind.com" },
  { email: "marcus.washington@setxind.com", code: "SICK", start: "2026-12-03", end: "2026-12-03", portion: "full", status: "approved", note: "Out sick. I called Dana this morning.", decider: "dana.hebert@setxind.com" },
  { email: "nina.patel@setxind.com", code: "VAC", start: "2026-12-04", end: "2026-12-04", portion: "half_pm", status: "approved", note: "Closing on the house. Back Monday if it runs long.", decider: "camille.brooks@setxind.com" },
  { email: "paul.duhon@setxind.com", code: "VAC", start: "2026-12-07", end: "2026-12-08", portion: "full", status: "approved", note: "Two days at the Nederland shop are covered.", decider: "luis.ramirez@setxind.com" },
  { email: "ashley.chen@setxind.com", code: "SICK", start: "2026-12-08", end: "2026-12-08", portion: "full", status: "pending", note: "Doctor appointment. I will have my phone after noon." },
  { email: "sarah.wilcox@setxind.com", code: "JURY", start: "2026-12-09", end: "2026-12-10", portion: "full", status: "approved", note: "Jury duty, Jefferson County. I will send the summons.", decider: "luis.ramirez@setxind.com" },
  { email: "owen.clark@setxind.com", code: "VAC", start: "2026-12-09", end: "2026-12-11", portion: "full", status: "approved", note: "Warehouse inventory is covered by the night shift.", decider: "renee.miller@setxind.com" },
  { email: "haley.fontenot@setxind.com", code: "PER", start: "2026-12-11", end: "2026-12-11", portion: "half_am", status: "approved", note: "School conference in the morning. Back on the jobsite after lunch.", decider: "dana.hebert@setxind.com" },
  { email: "kevin.nguyen@setxind.com", code: "VAC", start: "2026-12-14", end: "2026-12-18", portion: "full", status: "approved", note: "Wedding in Lafayette.", decider: "luis.ramirez@setxind.com" },
  { email: "robert.landry@setxind.com", code: "VAC", start: "2026-12-15", end: "2026-12-17", portion: "full", status: "approved", note: "Hunting camp. Cody has the call-out list.", decider: "james.boudreaux@setxind.com" },
  { email: "emily.frost@setxind.com", code: "PER", start: "2026-12-15", end: "2026-12-15", portion: "half_am", status: "pending", note: "Appointment, back before lunch." },
  { email: "devin.carter@setxind.com", code: "UNP", start: "2026-12-16", end: "2026-12-16", portion: "half_pm", status: "pending", note: "I need the afternoon. Unpaid is fine." },
  { email: "tyler.broussard@setxind.com", code: "PER", start: "2026-12-18", end: "2026-12-18", portion: "full", status: "pending", note: "School program. I can swap a Saturday if we are short." },
  { email: "megan.arceneaux@setxind.com", code: "VAC", start: "2026-12-21", end: "2026-12-23", portion: "full", status: "approved", note: "Christmas travel. Flights are already booked.", decider: "james.boudreaux@setxind.com" },
  { email: "jose.martinez@setxind.com", code: "VAC", start: "2026-12-21", end: "2026-12-22", portion: "full", status: "pending", note: "Family in Houston. Golden Pass crew is covered Wednesday on." },
  { email: "cody.guidry@setxind.com", code: "VAC", start: "2026-12-22", end: "2026-12-23", portion: "full", status: "pending", note: "Driving to Lake Charles for Christmas with family." },
  { email: "brandon.thibodeaux@setxind.com", code: "VAC", start: "2026-12-03", end: "2026-12-04", portion: "full", status: "pending", note: "Moving apartments. I can be on the phone for a shutdown call." },
  { email: "tyler.broussard@setxind.com", code: "VAC", start: "2026-12-28", end: "2026-12-31", portion: "full", status: "approved", note: "New Year's week.", decider: "james.boudreaux@setxind.com" },
  { email: "sarah.wilcox@setxind.com", code: "VAC", start: "2026-12-28", end: "2026-12-30", portion: "full", status: "pending", note: "Out the three days after Christmas." },
];

const HOLIDAYS: Array<[string, string]> = [
  ["2026-01-01", "New Year's Day"],
  ["2026-05-25", "Memorial Day"],
  ["2026-07-03", "Independence Day (observed)"],
  ["2026-09-07", "Labor Day"],
  ["2026-11-11", "Veterans Day"],
  ["2026-11-26", "Thanksgiving"],
  ["2026-11-27", "Day after Thanksgiving"],
  ["2026-12-24", "Christmas Eve"],
  ["2026-12-25", "Christmas Day"],
  ["2027-01-01", "New Year's Day"],
  ["2027-05-31", "Memorial Day"],
  ["2027-07-05", "Independence Day (observed)"],
  ["2027-09-06", "Labor Day"],
  ["2027-11-11", "Veterans Day"],
  ["2027-11-25", "Thanksgiving"],
  ["2027-11-26", "Day after Thanksgiving"],
  ["2027-12-24", "Christmas Eve"],
  ["2027-12-31", "New Year's Eve"],
];

type PolicySeed = {
  code: string;
  name: string;
  cadence: Cadence;
  hours: number;
  cap: number | null;
  carry: number | null;
  grantMonth?: number;
  grantDay?: number;
  anchor?: string;
};

const POLICIES: PolicySeed[] = [
  { code: "VAC", name: "Vacation — biweekly accrual", cadence: "biweekly", hours: 4.62, cap: 200, carry: 40, anchor: "2026-01-02" },
  { code: "SICK", name: "Sick — annual grant", cadence: "annual", hours: 40, cap: 40, carry: 0, grantMonth: 1, grantDay: 1 },
  { code: "PER", name: "Personal — annual grant", cadence: "annual", hours: 16, cap: 16, carry: 0, grantMonth: 1, grantDay: 1 },
  { code: "FLT", name: "Floating holiday — annual grant", cadence: "annual", hours: 8, cap: 8, carry: 0, grantMonth: 1, grantDay: 1 },
];

export async function seedIfEmpty(): Promise<void> {
  const count = await getPool().query(`SELECT count(*)::int AS n FROM users`);
  if (Number(count.rows[0].n) > 0) return;
  await seed();
}

export async function seed(): Promise<void> {
  const pool = getPool();
  const siteIds = new Map<string, string>();
  for (const [name, code, kind, city, address] of SITES) {
    const result = await pool.query(
      `INSERT INTO sites (name, code, kind, city, address) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [name, code, kind, city, address],
    );
    siteIds.set(code, String(result.rows[0].id));
  }
  const deptIds = new Map<string, string>();
  for (const [name, code] of DEPARTMENTS) {
    const result = await pool.query(`INSERT INTO departments (name, code) VALUES ($1, $2) RETURNING id`, [name, code]);
    deptIds.set(code, String(result.rows[0].id));
  }
  const typeIds = new Map<string, { id: string; balance: boolean; name: string }>();
  for (const type of LEAVE_TYPES) {
    const result = await pool.query(
      `INSERT INTO leave_types (code, name, paid, requires_balance, color, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [type.code, type.name, type.paid, type.balance, type.color, type.sort],
    );
    typeIds.set(type.code, { id: String(result.rows[0].id), balance: type.balance, name: type.name });
  }
  for (const policy of POLICIES) {
    await pool.query(
      `INSERT INTO accrual_policies
        (leave_type_id, name, cadence, hours_per_grant, cap_hours, carryover_max_hours, grant_month, grant_day, anchor_date)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        typeIds.get(policy.code)!.id,
        policy.name,
        policy.cadence,
        policy.hours,
        policy.cap,
        policy.carry,
        policy.grantMonth ?? null,
        policy.grantDay ?? null,
        policy.anchor ?? null,
      ],
    );
  }
  for (const [date, name] of HOLIDAYS) {
    await pool.query(`INSERT INTO holidays (name, holiday_date) VALUES ($1, $2)`, [name, date]);
  }

  const userIds = new Map<string, string>();
  for (const person of PEOPLE) {
    const result = await pool.query(
      `INSERT INTO users (email, name, role, site_id, department_id, employee_number, phone)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [person.email, person.name, person.role, siteIds.get(person.site), deptIds.get(person.dept), person.number, person.phone ?? null],
    );
    userIds.set(person.email, String(result.rows[0].id));
  }
  for (const person of PEOPLE) {
    if (!person.manager) continue;
    await pool.query(`UPDATE users SET manager_id = $2 WHERE id = $1`, [userIds.get(person.email), userIds.get(person.manager)]);
  }

  const holidayDates = HOLIDAYS.map(([date]) => date);
  for (const person of PEOPLE) {
    const userId = userIds.get(person.email)!;
    for (const policy of POLICIES) {
      const leaveTypeId = typeIds.get(policy.code)!.id;
      const carried = policy.code === "VAC" ? person.vacationCarry : 0;
      await insertLedger(pool, {
        userId,
        leaveTypeId,
        year: YEAR,
        amountHours: carried,
        reason: "carryover",
        note: carried ? `Brought forward from 2025` : `Opened ${YEAR}`,
      });
      const expected = expectedAccrualHours({
        cadence: policy.cadence,
        year: YEAR,
        asOf: AS_OF,
        hoursPerGrant: policy.hours,
        anchorDate: policy.anchor,
        grantMonth: policy.grantMonth,
        grantDay: policy.grantDay,
      });
      if (expected > 0) {
        const balance = await getBalance(pool, userId, leaveTypeId, YEAR);
        const split = grantWithCap(balance.bank, expected, policy.cap);
        await insertLedger(pool, {
          userId,
          leaveTypeId,
          year: YEAR,
          amountHours: expected,
          reason: "accrual",
          note: `${policy.name} through ${AS_OF}`,
        });
        if (split.forfeited > 0) {
          await insertLedger(pool, {
            userId,
            leaveTypeId,
            year: YEAR,
            amountHours: -split.forfeited,
            reason: "forfeiture",
            note: "Above the accrual cap",
          });
        }
      }
    }
  }

  const patricia = userIds.get("patricia.nguyen@setxind.com")!;
  const cody = userIds.get("cody.guidry@setxind.com")!;
  await insertLedger(pool, {
    userId: cody,
    leaveTypeId: typeIds.get("VAC")!.id,
    year: YEAR,
    amountHours: 4,
    reason: "adjustment",
    note: "Corrected 4.0 hours missed in the 2025 year-end import.",
    createdBy: patricia,
  });
  await pool.query(
    `INSERT INTO audit_log (actor_id, action, entity_type, entity_id, details)
     VALUES ($1, 'balance.adjust', 'balance', $2, $3::jsonb)`,
    [patricia, cody, JSON.stringify({ hours: 4, note: "Corrected 4.0 hours missed in the 2025 year-end import." })],
  );

  for (const request of REQUESTS) {
    const type = typeIds.get(request.code)!;
    const calc = calculateRequestHours({
      startDate: request.start,
      endDate: request.end,
      portion: request.portion,
      hoursPerDay: getConfig().hoursPerDay,
      holidays: holidayDates,
    });
    if (calc.errors.length || calc.hours <= 0) {
      throw new Error(`Seed request for ${request.email} ${request.start} failed: ${calc.errors.join(" ")}`);
    }
    const userId = userIds.get(request.email)!;
    if (type.balance && (request.status === "approved" || request.status === "pending")) {
      for (const [year, hours] of Object.entries(calc.hoursByYear)) {
        const balance = await getBalance(pool, userId, type.id, Number(year));
        if (balance.available + 0.001 < hours) {
          throw new Error(
            `${request.email} ${request.code} ${request.start} needs ${hours} but only ${balance.available} is available.`,
          );
        }
      }
    }
    const decider = request.decider ? userIds.get(request.decider)! : null;
    const inserted = await pool.query(
      `INSERT INTO time_off_requests
        (user_id, leave_type_id, start_date, end_date, portion, hours, business_days, note, status, decided_by, decided_at, decision_note, created_at)
       VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,
         CASE WHEN $9 = 'pending' THEN NULL ELSE $3::date - interval '6 days' END,
         $11,
         $3::date - interval '12 days'
       )
       RETURNING id`,
      [
        userId,
        type.id,
        request.start,
        request.end,
        request.portion,
        calc.hours,
        calc.businessDays,
        request.note,
        request.status,
        decider,
        request.decisionNote ?? null,
      ],
    );
    const requestId = String(inserted.rows[0].id);
    if (type.balance && request.status === "approved") {
      for (const [year, hours] of Object.entries(calc.hoursByYear)) {
        await insertLedger(pool, {
          userId,
          leaveTypeId: type.id,
          year: Number(year),
          amountHours: -hours,
          reason: "usage",
          requestId,
          note: "Approved time off",
          createdBy: decider,
        });
      }
    }
    if (type.balance && request.status === "pending") {
      for (const [year, hours] of Object.entries(calc.hoursByYear)) {
        await insertLedger(pool, {
          userId,
          leaveTypeId: type.id,
          year: Number(year),
          amountHours: -hours,
          reason: "pending_hold",
          requestId,
          note: "Held for a pending request",
          createdBy: userId,
        });
      }
    }
    if (request.status === "pending") {
      const manager = PEOPLE.find((person) => person.email === request.email)?.manager;
      const managerId = manager ? userIds.get(manager) : patricia;
      const managerEmail = manager ?? "patricia.nguyen@setxind.com";
      const managerName = PEOPLE.find((person) => person.email === managerEmail)?.name ?? "HR";
      const raw = randomBytes(32).toString("base64url");
      const hash = createHash("sha256").update(raw).digest("hex");
      await pool.query(
        `INSERT INTO approval_tokens (request_id, manager_id, token_hash, expires_at)
         VALUES ($1, $2, $3, now() + interval '30 days')`,
        [requestId, managerId, hash],
      );
      const message = approvalEmail({
        to: managerEmail,
        managerName,
        employeeName: PEOPLE.find((person) => person.email === request.email)!.name,
        leaveType: type.name,
        startDate: request.start,
        endDate: request.end,
        portion: request.portion,
        hours: calc.hours,
        note: request.note,
        token: raw,
      });
      await pool.query(
        `INSERT INTO email_log (to_email, subject, body_text, body_html, provider) VALUES ($1, $2, $3, $4, 'console')`,
        [message.to, message.subject, message.text, message.html],
      );
    }
  }

  console.log(`Seeded ${PEOPLE.length} people, ${SITES.length} locations, and ${REQUESTS.length} requests.`);
}

async function resetDemo(): Promise<void> {
  await getPool().query(`
    TRUNCATE TABLE
      audit_log, email_log, approval_tokens, balance_ledger, time_off_requests,
      accrual_policies, holidays, users, leave_types, departments, sites
    RESTART IDENTITY CASCADE
  `);
}

if (require.main === module) {
  const force = process.argv.includes("--force");
  migrate()
    .then(async () => {
      if (getConfig().nodeEnv === "production" && process.env.ALLOW_DEMO_SEED !== "true") {
        throw new Error("Refusing to seed demo data in production. Set ALLOW_DEMO_SEED=true to override.");
      }
      if (force) await resetDemo();
      const existing = await getPool().query(`SELECT count(*)::int AS n FROM users`);
      if (Number(existing.rows[0].n) > 0) {
        console.log("Users already exist. Run with --force to replace demo data.");
        return;
      }
      await seed();
    })
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
