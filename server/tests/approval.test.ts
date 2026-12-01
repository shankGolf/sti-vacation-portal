import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { closePool, getPool } from "../src/db";
import { assertCanCancel, assertCanDecide } from "../src/domain/approval";
import { migrate } from "../src/migrate";
import { runAccruals } from "../src/services/accrualRun";
import { getBalance } from "../src/services/balances";
import type { UserDto } from "../src/services/directory";
import { getUserByEmail } from "../src/services/directory";
import { createRequest, decideByToken, decideRequest, cancelRequest } from "../src/services/requests";
import { importBalances } from "../src/services/importExport";

describe("approval rules", () => {
  const employee = { id: "emp", role: "employee" as const, active: true };
  const manager = { id: "mgr", role: "manager" as const, active: true };
  const hr = { id: "hr", role: "hr_admin" as const, active: true };
  const stranger = { id: "other", role: "manager" as const, active: true };
  const pending = { id: "req", userId: "emp", status: "pending" as const, managerId: "mgr" };

  it("lets the employee cancel a pending request only", () => {
    expect(assertCanCancel(employee, pending)).toBeNull();
    expect(assertCanCancel(manager, pending)).toMatch(/own request/);
    expect(assertCanCancel(employee, { ...pending, status: "approved" })).toMatch(/pending/);
  });

  it("lets the direct manager or HR decide, and blocks everyone else", () => {
    expect(assertCanDecide(manager, pending)).toBeNull();
    expect(assertCanDecide(hr, pending)).toBeNull();
    expect(assertCanDecide(employee, pending)).toMatch(/own request/);
    expect(assertCanDecide(stranger, pending)).toMatch(/not the approver/);
    expect(assertCanDecide(manager, { ...pending, status: "approved" })).toMatch(/already been decided/);
    expect(assertCanDecide({ ...manager, active: false }, pending)).toMatch(/inactive/);
  });
});

describe("approval flow", () => {
  beforeAll(async () => {
    await migrate();
  });

  beforeEach(async () => {
    await getPool().query(`
      TRUNCATE TABLE
        audit_log, email_log, approval_tokens, balance_ledger, time_off_requests,
        accrual_policies, holidays, users, leave_types, departments, sites
      RESTART IDENTITY CASCADE
    `);
    await seedFixture();
  });

  afterAll(async () => {
    await closePool();
  });

  it("holds hours on submit, moves them to used on approval, and releases them on deny or cancel", async () => {
    const employee = await mustUser("worker@setxind.com");
    const manager = await mustUser("boss@setxind.com");
    const vacation = await leaveId("VAC");

    const created = await createRequest(employee, {
      leaveTypeId: vacation,
      startDate: "2026-12-07",
      endDate: "2026-12-07",
      portion: "full",
      note: "Shop is covered",
    });
    expect(created.request.status).toBe("pending");
    expect(created.request.hours).toBe(8);
    let balance = await getBalance(getPool(), employee.id, vacation, 2026);
    expect(balance.pending).toBe(8);
    expect(balance.available).toBe(32);
    expect(balance.used).toBe(0);

    const approved = await decideRequest(manager, created.request.id, "approve", "See you Monday.");
    expect(approved.status).toBe("approved");
    expect(approved.decisionNote).toBe("See you Monday.");
    balance = await getBalance(getPool(), employee.id, vacation, 2026);
    expect(balance.pending).toBe(0);
    expect(balance.used).toBe(8);
    expect(balance.available).toBe(32);

    await expect(decideRequest(manager, created.request.id, "deny")).rejects.toThrow(/already been decided/i);

    const second = await createRequest(employee, {
      leaveTypeId: vacation,
      startDate: "2026-12-08",
      endDate: "2026-12-09",
      portion: "full",
    });
    expect(second.request.hours).toBe(16);
    const denied = await decideRequest(manager, second.request.id, "deny", "Turnaround week.");
    expect(denied.status).toBe("denied");
    balance = await getBalance(getPool(), employee.id, vacation, 2026);
    expect(balance.pending).toBe(0);
    expect(balance.used).toBe(8);
    expect(balance.available).toBe(32);

    const third = await createRequest(employee, {
      leaveTypeId: vacation,
      startDate: "2026-12-10",
      endDate: "2026-12-10",
      portion: "half_am",
    });
    expect(third.request.hours).toBe(4);
    const cancelled = await cancelRequest(employee, third.request.id);
    expect(cancelled.status).toBe("cancelled");
    balance = await getBalance(getPool(), employee.id, vacation, 2026);
    expect(balance.pending).toBe(0);
    expect(balance.available).toBe(32);
  });

  it("rejects a second overlapping request and a request the balance cannot cover", async () => {
    const employee = await mustUser("worker@setxind.com");
    const vacation = await leaveId("VAC");
    await createRequest(employee, {
      leaveTypeId: vacation,
      startDate: "2026-12-14",
      endDate: "2026-12-16",
      portion: "full",
    });
    await expect(
      createRequest(employee, {
        leaveTypeId: vacation,
        startDate: "2026-12-16",
        endDate: "2026-12-16",
        portion: "full",
      }),
    ).rejects.toThrow(/overlaps/i);

    await expect(
      createRequest(employee, {
        leaveTypeId: vacation,
        startDate: "2026-12-21",
        endDate: "2026-12-30",
        portion: "full",
      }),
    ).rejects.toThrow(/available/i);
  });

  it("lets HR approve, blocks the employee and a manager who is not theirs, and honors a one-time email link", async () => {
    const employee = await mustUser("worker@setxind.com");
    const outsider = await mustUser("outsider@setxind.com");
    const hr = await mustUser("hr@setxind.com");
    const vacation = await leaveId("VAC");

    await expect(
      createRequest(employee, {
        leaveTypeId: vacation,
        startDate: "2026-12-01",
        endDate: "2026-12-01",
        portion: "full",
      }).then((result) => decideRequest(employee, result.request.id, "approve")),
    ).rejects.toThrow(/own request/i);

    const created = await createRequest(employee, {
      leaveTypeId: vacation,
      startDate: "2026-12-02",
      endDate: "2026-12-02",
      portion: "full",
    });
    await expect(decideRequest(outsider, created.request.id, "approve")).rejects.toThrow(/not the approver/i);

    const mail = await getPool().query(`SELECT body_text FROM email_log WHERE to_email = 'boss@setxind.com' ORDER BY created_at DESC LIMIT 1`);
    const token = String(mail.rows[0].body_text).match(/\/decide\/([A-Za-z0-9_-]+)/)?.[1];
    expect(token).toBeTruthy();
    const viaLink = await decideByToken(token!, "approve");
    expect(viaLink.status).toBe("approved");
    await expect(decideByToken(token!, "deny")).rejects.toThrow(/already been decided|already used/i);

    const hrRequest = await createRequest(employee, {
      leaveTypeId: vacation,
      startDate: "2026-12-03",
      endDate: "2026-12-03",
      portion: "full",
    });
    const hrDecision = await decideRequest(hr, hrRequest.request.id, "approve");
    expect(hrDecision.status).toBe("approved");
    expect(hrDecision.decidedByName).toBe("Harper Admin");
  });

  it("does not hold a balance for unpaid time", async () => {
    const employee = await mustUser("worker@setxind.com");
    const unpaid = await leaveId("UNP");
    const created = await createRequest(employee, {
      leaveTypeId: unpaid,
      startDate: "2026-12-18",
      endDate: "2026-12-18",
      portion: "half_pm",
    });
    expect(created.request.hours).toBe(4);
    const ledger = await getPool().query(`SELECT count(*)::int AS n FROM balance_ledger WHERE request_id = $1`, [
      created.request.id,
    ]);
    expect(ledger.rows[0].n).toBe(0);
  });

  it("warns when a teammate is already off but still accepts the request", async () => {
    const employee = await mustUser("worker@setxind.com");
    const teammate = await mustUser("teammate@setxind.com");
    const manager = await mustUser("boss@setxind.com");
    const vacation = await leaveId("VAC");
    const theirs = await createRequest(teammate, {
      leaveTypeId: vacation,
      startDate: "2026-12-22",
      endDate: "2026-12-22",
      portion: "full",
    });
    await decideRequest(manager, theirs.request.id, "approve");
    const mine = await createRequest(employee, {
      leaveTypeId: vacation,
      startDate: "2026-12-22",
      endDate: "2026-12-22",
      portion: "full",
    });
    expect(mine.request.status).toBe("pending");
    expect(mine.warnings.some((warning) => warning.includes("Taylor Crew"))).toBe(true);
  });

  it("opens the next year once, caps carryover, and does not double-post when the run is repeated", async () => {
    const employee = await mustUser("worker@setxind.com");
    const vacation = await leaveId("VAC");
    await importBalances(employee.id, "email,leave_type_code,year,hours,note\nworker@setxind.com,VAC,2026,50,Opening\n");
    const first = await runAccruals(null, "2027-01-20");
    expect(first.yearsOpened).toBeGreaterThan(0);
    const carried = await getBalance(getPool(), employee.id, vacation, 2027);
    const closed = await getBalance(getPool(), employee.id, vacation, 2026);
    expect(carried.carried).toBe(40);
    expect(closed.forfeited).toBe(10);
    expect(closed.carriedOut).toBe(40);
    expect(closed.available).toBe(0);
    expect(carried.accrued).toBe(10);
    const again = await runAccruals(null, "2027-01-20");
    expect(again.yearsOpened).toBe(0);
    expect(again.grantsPosted).toBe(0);
    const rerun = await getBalance(getPool(), employee.id, vacation, 2027);
    expect(rerun.carried).toBe(40);
    expect(rerun.accrued).toBe(10);
    expect(rerun.available).toBe(50);
  });

  it("serves a health check", async () => {
    const app = createApp();
    const server = app.listen(0);
    try {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("no port");
      const response = await fetch(`http://127.0.0.1:${address.port}/api/health`);
      expect(response.status).toBe(200);
      const body = (await response.json()) as { ok: boolean };
      expect(body.ok).toBe(true);
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    }
  });
});

async function mustUser(email: string): Promise<UserDto> {
  const user = await getUserByEmail(getPool(), email);
  if (!user) throw new Error(`missing ${email}`);
  return user;
}

async function leaveId(code: string): Promise<string> {
  const result = await getPool().query(`SELECT id FROM leave_types WHERE code = $1`, [code]);
  return String(result.rows[0].id);
}

async function seedFixture(): Promise<void> {
  const pool = getPool();
  const site = await pool.query(
    `INSERT INTO sites (name, code, kind, city) VALUES ('Beaumont Headquarters', 'BMT-HQ', 'site', 'Beaumont') RETURNING id`,
  );
  const dept = await pool.query(`INSERT INTO departments (name, code) VALUES ('Operations', 'OPS') RETURNING id`);
  const vacation = await pool.query(
    `INSERT INTO leave_types (code, name, paid, requires_balance, color, sort_order)
     VALUES ('VAC', 'Vacation', true, true, '#1D6A8A', 1) RETURNING id`,
  );
  await pool.query(
    `INSERT INTO leave_types (code, name, paid, requires_balance, color, sort_order)
     VALUES ('UNP', 'Unpaid', false, false, '#5C6570', 2)`,
  );
  await pool.query(
    `INSERT INTO accrual_policies
      (leave_type_id, name, cadence, hours_per_grant, cap_hours, carryover_max_hours, grant_month, grant_day)
     VALUES ($1, 'Vacation annual', 'annual', 10, NULL, 40, 1, 1)`,
    [vacation.rows[0].id],
  );
  await pool.query(`INSERT INTO holidays (name, holiday_date) VALUES ('Christmas Eve', '2026-12-24')`);

  async function addUser(email: string, name: string, role: string, managerEmail?: string): Promise<string> {
    const manager = managerEmail
      ? await pool.query(`SELECT id FROM users WHERE email = $1`, [managerEmail])
      : { rows: [{ id: null }] };
    const result = await pool.query(
      `INSERT INTO users (email, name, role, site_id, department_id, manager_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [email, name, role, site.rows[0].id, dept.rows[0].id, manager.rows[0].id],
    );
    return String(result.rows[0].id);
  }

  const hr = await addUser("hr@setxind.com", "Harper Admin", "hr_admin");
  await addUser("boss@setxind.com", "Jordan Boss", "manager");
  await addUser("outsider@setxind.com", "Casey Other", "manager");
  const worker = await addUser("worker@setxind.com", "Alex Worker", "employee", "boss@setxind.com");
  const teammate = await addUser("teammate@setxind.com", "Taylor Crew", "employee", "boss@setxind.com");
  await pool.query(
    `INSERT INTO balance_ledger (user_id, leave_type_id, year, amount_hours, reason, note, created_by)
     VALUES ($1, $2, 2026, 40, 'import', 'Opening balance', $3),
            ($4, $2, 2026, 40, 'import', 'Opening balance', $3)`,
    [worker, vacation.rows[0].id, hr, teammate],
  );
}
