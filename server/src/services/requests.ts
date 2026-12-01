import { createHash, randomBytes } from "crypto";
import type { PoolClient } from "pg";
import { removeCalendarEvent, syncApprovedTimeOff } from "../calendar/sync";
import { getConfig } from "../config";
import { getPool, num, withTx, type Db } from "../db";
import { assertCanCancel, assertCanDecide, type Decision, type RequestStatus } from "../domain/approval";
import { formatRange, todayISO, yearOf } from "../domain/dates";
import { calculateRequestHours, portionLabel, type Portion } from "../domain/hours";
import { approvalEmail, decisionEmail } from "../email/templates";
import { sendEmail } from "../email/provider";
import { badRequest, forbidden, notFound } from "../errors";
import { audit } from "./audit";
import { getBalance, insertLedger } from "./balances";
import { getLeaveType, getUserById, listHrAdmins, requireUser, type UserDto } from "./directory";

export type RequestDto = {
  id: string;
  status: "pending" | "approved" | "denied" | "cancelled";
  startDate: string;
  endDate: string;
  portion: Portion;
  hours: number;
  businessDays: number;
  note: string | null;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
  calendarSyncStatus: string | null;
  leaveType: {
    id: string;
    code: string;
    name: string;
    color: string;
    paid: boolean;
    requiresBalance: boolean;
  };
  employee: {
    id: string;
    name: string;
    email: string;
    employeeNumber: string | null;
    siteId: string | null;
    siteName: string | null;
    departmentId: string | null;
    departmentName: string | null;
    managerId: string | null;
    managerName: string | null;
  };
  decidedByName: string | null;
};

const REQUEST_SQL = `
  SELECT r.id, r.status, r.start_date, r.end_date, r.portion, r.hours, r.business_days, r.note,
         r.decision_note, r.decided_at, r.created_at, r.calendar_sync_status,
         lt.id AS leave_type_id, lt.code AS leave_code, lt.name AS leave_name, lt.color, lt.paid, lt.requires_balance,
         u.id AS employee_id, u.name AS employee_name, u.email AS employee_email, u.employee_number,
         u.site_id, s.name AS site_name, u.department_id, d.name AS department_name,
         u.manager_id, mgr.name AS manager_name,
         decider.name AS decided_by_name
  FROM time_off_requests r
  JOIN leave_types lt ON lt.id = r.leave_type_id
  JOIN users u ON u.id = r.user_id
  LEFT JOIN sites s ON s.id = u.site_id
  LEFT JOIN departments d ON d.id = u.department_id
  LEFT JOIN users mgr ON mgr.id = u.manager_id
  LEFT JOIN users decider ON decider.id = r.decided_by
`;

export function mapRequest(row: Record<string, unknown>): RequestDto {
  return {
    id: String(row.id),
    status: row.status as RequestDto["status"],
    startDate: String(row.start_date),
    endDate: String(row.end_date),
    portion: row.portion as Portion,
    hours: num(row.hours),
    businessDays: Number(row.business_days),
    note: (row.note as string | null) ?? null,
    decisionNote: (row.decision_note as string | null) ?? null,
    decidedAt: row.decided_at ? new Date(row.decided_at as string).toISOString() : null,
    createdAt: new Date(row.created_at as string).toISOString(),
    calendarSyncStatus: (row.calendar_sync_status as string | null) ?? null,
    leaveType: {
      id: String(row.leave_type_id),
      code: String(row.leave_code),
      name: String(row.leave_name),
      color: String(row.color),
      paid: Boolean(row.paid),
      requiresBalance: Boolean(row.requires_balance),
    },
    employee: {
      id: String(row.employee_id),
      name: String(row.employee_name),
      email: String(row.employee_email),
      employeeNumber: (row.employee_number as string | null) ?? null,
      siteId: (row.site_id as string | null) ?? null,
      siteName: (row.site_name as string | null) ?? null,
      departmentId: (row.department_id as string | null) ?? null,
      departmentName: (row.department_name as string | null) ?? null,
      managerId: (row.manager_id as string | null) ?? null,
      managerName: (row.manager_name as string | null) ?? null,
    },
    decidedByName: (row.decided_by_name as string | null) ?? null,
  };
}

export type PreviewResult = {
  hours: number;
  businessDays: number;
  dates: string[];
  holidayDates: string[];
  portion: Portion;
  portionLabel: string;
  warnings: string[];
  errors: string[];
  balances: Array<{ year: number; available: number; hours: number; remaining: number }>;
  approverNames: string[];
};

export async function previewRequest(
  actor: UserDto,
  input: {
    leaveTypeId: string;
    startDate: string;
    endDate: string;
    portion: Portion;
    hoursOverride?: number | null;
  },
): Promise<PreviewResult> {
  const pool = getPool();
  const built = await buildPreview(pool, actor, input);
  return built.preview;
}

export async function createRequest(
  actor: UserDto,
  input: {
    leaveTypeId: string;
    startDate: string;
    endDate: string;
    portion: Portion;
    hoursOverride?: number | null;
    note?: string | null;
  },
): Promise<{ request: RequestDto; warnings: string[] }> {
  const warnings: string[] = [];
  const pendingEmails: Array<ReturnType<typeof approvalEmail>> = [];

  const requestId = await withTx(async (client) => {
    await client.query(`SELECT id FROM users WHERE id = $1 FOR UPDATE`, [actor.id]);
    const built = await buildPreview(client, actor, input);
    if (built.preview.errors.length) {
      throw badRequest(built.preview.errors[0], built.preview);
    }
    warnings.push(...built.preview.warnings);
    const approvers = await approversFor(client, actor);
    if (approvers.length === 0) {
      throw badRequest("No approver is assigned. Ask HR to set your manager.");
    }

    const inserted = await client.query(
      `INSERT INTO time_off_requests
        (user_id, leave_type_id, start_date, end_date, portion, hours, business_days, note, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending')
       RETURNING id`,
      [
        actor.id,
        input.leaveTypeId,
        input.startDate,
        input.endDate,
        input.portion,
        built.preview.hours,
        built.preview.businessDays,
        input.note?.trim() || null,
      ],
    );
    const id = String(inserted.rows[0].id);
    if (built.leaveType.requiresBalance) {
      for (const [year, hours] of Object.entries(built.hoursByYear)) {
        await insertLedger(client, {
          userId: actor.id,
          leaveTypeId: built.leaveType.id,
          year: Number(year),
          amountHours: -hours,
          reason: "pending_hold",
          requestId: id,
          note: "Held for a pending request",
          createdBy: actor.id,
        });
      }
    }
    for (const approver of approvers) {
      const token = newToken();
      await client.query(
        `INSERT INTO approval_tokens (request_id, manager_id, token_hash, expires_at)
         VALUES ($1, $2, $3, now() + interval '14 days')`,
        [id, approver.id, token.hash],
      );
      pendingEmails.push(
        approvalEmail({
          to: approver.email,
          managerName: approver.name,
          employeeName: actor.name,
          leaveType: built.leaveType.name,
          startDate: input.startDate,
          endDate: input.endDate,
          portion: input.portion,
          hours: built.preview.hours,
          note: input.note?.trim() || null,
          token: token.raw,
        }),
      );
    }
    await audit(client, {
      actorId: actor.id,
      action: "request.create",
      entityType: "time_off_request",
      entityId: id,
      details: { hours: built.preview.hours, start: input.startDate, end: input.endDate },
    });
    return id;
  });

  for (const message of pendingEmails) {
    try {
      await sendEmail(message);
    } catch (error) {
      warnings.push(`The request was saved, but the email to ${message.to} could not be sent.`);
      console.error(error);
    }
  }

  const request = await getRequest(getPool(), requestId);
  if (!request) throw notFound("Request not found.");
  return { request, warnings };
}

export async function cancelRequest(actor: UserDto, requestId: string): Promise<RequestDto> {
  const calendar = await withTx(async (client) => {
    const row = await lockRequest(client, requestId);
    const employee = await requireUser(client, String(row.user_id));
    let synced: { email: string; eventId: string } | null = null;
    if (row.status === "pending") {
      const ownerCancel = assertCanCancel(actor, {
        id: requestId,
        userId: employee.id,
        status: "pending",
        managerId: employee.manager?.id ?? null,
      });
      if (ownerCancel && actor.role !== "hr_admin") throw forbidden(ownerCancel);
      await releaseHolds(client, requestId, actor.id);
    } else if (row.status === "approved" && actor.role === "hr_admin") {
      await reverseUsage(client, requestId, actor.id);
      if (row.calendar_event_id) {
        synced = { email: employee.email, eventId: String(row.calendar_event_id) };
      }
    } else {
      throw badRequest("Only a pending request can be cancelled. HR can also cancel an approved request.");
    }
    await client.query(
      `UPDATE time_off_requests
       SET status = 'cancelled', updated_at = now(), decided_by = COALESCE(decided_by, $2), decided_at = COALESCE(decided_at, now())
       WHERE id = $1`,
      [requestId, actor.id],
    );
    await client.query(`UPDATE approval_tokens SET used_at = now() WHERE request_id = $1 AND used_at IS NULL`, [requestId]);
    await audit(client, {
      actorId: actor.id,
      action: "request.cancel",
      entityType: "time_off_request",
      entityId: requestId,
    });
    return synced;
  });

  if (calendar) {
    const removed = await removeCalendarEvent({ employeeEmail: calendar.email, eventId: calendar.eventId });
    await getPool().query(
      `UPDATE time_off_requests SET calendar_event_id = NULL, calendar_sync_status = $2, updated_at = now() WHERE id = $1`,
      [requestId, removed.status],
    );
  }
  const request = await getRequest(getPool(), requestId);
  if (!request) throw notFound("Request not found.");
  return request;
}

export async function decideRequest(
  actor: UserDto,
  requestId: string,
  decision: Decision,
  note?: string | null,
): Promise<RequestDto> {
  const outcome = await withTx((client) => applyDecision(client, actor, requestId, decision, note));
  await afterDecision(outcome);
  const request = await getRequest(getPool(), requestId);
  if (!request) throw notFound("Request not found.");
  return request;
}

export async function decideByToken(token: string, decision: Decision, note?: string | null): Promise<RequestDto> {
  const outcome = await withTx(async (client) => {
    const hash = sha256(token);
    const found = await client.query(
      `SELECT request_id, manager_id, expires_at, used_at
       FROM approval_tokens WHERE token_hash = $1 FOR UPDATE`,
      [hash],
    );
    const row = found.rows[0];
    if (!row) throw notFound("This approval link is not valid.");
    if (row.used_at) throw badRequest("This approval link was already used.");
    if (new Date(row.expires_at as string).getTime() < Date.now()) {
      throw badRequest("This approval link has expired. Sign in and use the approval queue.");
    }
    const actor = await requireUser(client, String(row.manager_id));
    return applyDecision(client, actor, String(row.request_id), decision, note);
  });
  await afterDecision(outcome);
  const request = await getRequest(getPool(), outcome.requestId);
  if (!request) throw notFound("Request not found.");
  return request;
}

export async function getRequest(db: Db, id: string): Promise<RequestDto | null> {
  const result = await db.query(`${REQUEST_SQL} WHERE r.id = $1`, [id]);
  return result.rows[0] ? mapRequest(result.rows[0]) : null;
}

export function canViewRequest(actor: UserDto, request: RequestDto): boolean {
  if (actor.role === "hr_admin") return true;
  if (request.employee.id === actor.id) return true;
  if (actor.role === "manager" && request.employee.managerId === actor.id) return true;
  return false;
}

export async function listRequests(
  actor: UserDto,
  query: { scope: "mine" | "team" | "company"; status?: string; from?: string; to?: string },
): Promise<RequestDto[]> {
  const params: unknown[] = [];
  const where: string[] = [];
  if (query.scope === "mine") {
    params.push(actor.id);
    where.push(`r.user_id = $${params.length}`);
  } else   if (query.scope === "team") {
    if (actor.role === "hr_admin") {
      // HR reviews every pending request, not only direct reports.
    } else if (actor.role === "manager") {
      params.push(actor.id);
      where.push(`u.manager_id = $${params.length}`);
    } else {
      throw forbidden("The approval queue is for managers and HR.");
    }
  } else {
    if (actor.role !== "hr_admin") throw forbidden("Company-wide requests are limited to HR.");
  }
  if (query.status) {
    params.push(query.status);
    where.push(`r.status = $${params.length}`);
  }
  if (query.from) {
    params.push(query.from);
    where.push(`r.end_date >= $${params.length}`);
  }
  if (query.to) {
    params.push(query.to);
    where.push(`r.start_date <= $${params.length}`);
  }
  const sql = `${REQUEST_SQL} ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY r.start_date, r.created_at LIMIT 500`;
  const result = await getPool().query(sql, params);
  return result.rows.map(mapRequest);
}

export type CalendarEvent = {
  id: string;
  userId: string;
  userName: string;
  leaveType: string;
  leaveCode: string;
  color: string;
  startDate: string;
  endDate: string;
  portion: Portion;
  hours: number;
  status: string;
  siteId: string | null;
  siteName: string | null;
  departmentId: string | null;
  departmentName: string | null;
};

export async function calendarEvents(input: {
  from: string;
  to: string;
  siteId?: string;
  departmentId?: string;
  status?: string;
}): Promise<CalendarEvent[]> {
  const params: unknown[] = [input.from, input.to];
  const where = [`r.end_date >= $1`, `r.start_date <= $2`, `r.status IN ('pending', 'approved')`];
  if (input.siteId) {
    params.push(input.siteId);
    where.push(`u.site_id = $${params.length}`);
  }
  if (input.departmentId) {
    params.push(input.departmentId);
    where.push(`u.department_id = $${params.length}`);
  }
  if (input.status === "pending" || input.status === "approved") {
    params.push(input.status);
    where.push(`r.status = $${params.length}`);
  }
  const result = await getPool().query(
    `SELECT r.id, r.start_date, r.end_date, r.portion, r.hours, r.status,
            lt.name AS leave_name, lt.code AS leave_code, lt.color,
            u.id AS user_id, u.name AS user_name, u.site_id, s.name AS site_name,
            u.department_id, d.name AS department_name
     FROM time_off_requests r
     JOIN users u ON u.id = r.user_id
     JOIN leave_types lt ON lt.id = r.leave_type_id
     LEFT JOIN sites s ON s.id = u.site_id
     LEFT JOIN departments d ON d.id = u.department_id
     WHERE ${where.join(" AND ")}
     ORDER BY r.start_date, u.name
     LIMIT 1000`,
    params,
  );
  return result.rows.map((row) => ({
    id: String(row.id),
    userId: String(row.user_id),
    userName: String(row.user_name),
    leaveType: String(row.leave_name),
    leaveCode: String(row.leave_code),
    color: String(row.color),
    startDate: String(row.start_date),
    endDate: String(row.end_date),
    portion: row.portion as Portion,
    hours: num(row.hours),
    status: String(row.status),
    siteId: (row.site_id as string | null) ?? null,
    siteName: (row.site_name as string | null) ?? null,
    departmentId: (row.department_id as string | null) ?? null,
    departmentName: (row.department_name as string | null) ?? null,
  }));
}

export async function decisionPreview(token: string): Promise<{ request: RequestDto; expired: boolean; used: boolean; approverName: string }> {
  const hash = sha256(token);
  const found = await getPool().query(
    `SELECT t.request_id, t.expires_at, t.used_at, u.name AS approver_name
     FROM approval_tokens t JOIN users u ON u.id = t.manager_id
     WHERE t.token_hash = $1`,
    [hash],
  );
  const row = found.rows[0];
  if (!row) throw notFound("This approval link is not valid.");
  const request = await getRequest(getPool(), String(row.request_id));
  if (!request) throw notFound("Request not found.");
  return {
    request,
    expired: new Date(row.expires_at as string).getTime() < Date.now(),
    used: Boolean(row.used_at) || request.status !== "pending",
    approverName: String(row.approver_name),
  };
}

async function buildPreview(
  db: Db,
  actor: UserDto,
  input: {
    leaveTypeId: string;
    startDate: string;
    endDate: string;
    portion: Portion;
    hoursOverride?: number | null;
  },
): Promise<{ preview: PreviewResult; leaveType: NonNullable<Awaited<ReturnType<typeof getLeaveType>>>; hoursByYear: Record<number, number> }> {
  const leaveType = await getLeaveType(db, input.leaveTypeId);
  if (!leaveType || !leaveType.active) throw badRequest("Choose a time-off type.");
  const holidays = await holidayDates(db, actor.site?.id ?? null, input.startDate, input.endDate);
  const calc = calculateRequestHours({
    startDate: input.startDate,
    endDate: input.endDate,
    portion: input.portion,
    hoursPerDay: getConfig().hoursPerDay,
    holidays,
    hoursOverride: input.hoursOverride,
  });
  const errors = [...calc.errors];
  const warnings = [...calc.warnings];

  if (!errors.length) {
    const overlaps = await ownOverlaps(db, actor.id, input.startDate, input.endDate);
    if (overlaps.length) {
      errors.push(`You already have ${overlaps[0].status} time off that overlaps these dates (${overlaps[0].label}).`);
    }
  }

  const balances: PreviewResult["balances"] = [];
  if (!errors.length && leaveType.requiresBalance) {
    for (const [yearKey, hours] of Object.entries(calc.hoursByYear)) {
      const year = Number(yearKey);
      const balance = await getBalance(db, actor.id, leaveType.id, year);
      const remaining = Math.round((balance.available - hours + Number.EPSILON) * 100) / 100;
      balances.push({ year, available: balance.available, hours, remaining });
      if (balance.available + 0.001 < hours) {
        errors.push(
          `${leaveType.name} has ${balance.available.toFixed(2)} hours available in ${year} and this request needs ${hours.toFixed(2)}.`,
        );
      }
    }
  }

  if (!errors.length) {
    const teammates = await teamOverlaps(db, actor, input.startDate, input.endDate);
    for (const mate of teammates) warnings.push(mate);
  }

  const approvers = errors.length ? [] : await approversFor(db, actor);
  return {
    leaveType,
    hoursByYear: calc.hoursByYear,
    preview: {
      hours: calc.hours,
      businessDays: calc.businessDays,
      dates: calc.dates,
      holidayDates: calc.holidayDates,
      portion: input.portion,
      portionLabel: portionLabel(input.portion),
      warnings,
      errors,
      balances,
      approverNames: approvers.map((person) => person.name),
    },
  };
}

async function holidayDates(db: Db, siteId: string | null, from: string, to: string): Promise<string[]> {
  const result = await db.query(
    `SELECT holiday_date::text AS holiday_date
     FROM holidays
     WHERE holiday_date BETWEEN $1 AND $2
       AND (site_id IS NULL OR site_id = $3)`,
    [from, to, siteId],
  );
  return result.rows.map((row) => String(row.holiday_date).slice(0, 10));
}

async function ownOverlaps(db: Db, userId: string, start: string, end: string): Promise<Array<{ status: string; label: string }>> {
  const result = await db.query(
    `SELECT r.status, r.start_date::text AS start_date, r.end_date::text AS end_date, lt.name
     FROM time_off_requests r
     JOIN leave_types lt ON lt.id = r.leave_type_id
     WHERE r.user_id = $1 AND r.status IN ('pending', 'approved')
       AND r.start_date <= $3 AND r.end_date >= $2`,
    [userId, start, end],
  );
  return result.rows.map((row) => ({
    status: String(row.status),
    label: `${row.name} ${formatRange(String(row.start_date).slice(0, 10), String(row.end_date).slice(0, 10))}`,
  }));
}

async function teamOverlaps(db: Db, actor: UserDto, start: string, end: string): Promise<string[]> {
  const managerId = actor.manager?.id ?? null;
  const departmentId = actor.department?.id ?? null;
  if (!managerId && !departmentId) return [];
  const result = await db.query(
    `SELECT u.name, r.status, r.start_date::text AS start_date, r.end_date::text AS end_date, lt.name AS leave_name
     FROM time_off_requests r
     JOIN users u ON u.id = r.user_id
     JOIN leave_types lt ON lt.id = r.leave_type_id
     WHERE r.status IN ('pending', 'approved')
       AND r.start_date <= $2 AND r.end_date >= $1
       AND u.id <> $3
       AND (
         ($4::uuid IS NOT NULL AND u.manager_id = $4)
         OR ($4::uuid IS NULL AND u.department_id = $5)
       )
     ORDER BY r.start_date
     LIMIT 8`,
    [start, end, actor.id, managerId, departmentId],
  );
  return result.rows.map((row) => {
    const when = formatRange(String(row.start_date).slice(0, 10), String(row.end_date).slice(0, 10));
    return `${row.name} is also off ${when} (${row.status}, ${row.leave_name}).`;
  });
}

async function approversFor(db: Db, employee: UserDto): Promise<UserDto[]> {
  if (employee.manager?.id) {
    const manager = await getUserById(db, employee.manager.id);
    if (manager?.active) return [manager];
  }
  return listHrAdmins(db);
}

type DecisionOutcome = {
  requestId: string;
  decision: Decision;
  employeeEmail: string;
  employeeName: string;
  leaveType: string;
  startDate: string;
  endDate: string;
  portion: Portion;
  hours: number;
  approverName: string;
  note: string | null;
};

async function applyDecision(
  client: PoolClient,
  actor: UserDto,
  requestId: string,
  decision: Decision,
  note?: string | null,
): Promise<DecisionOutcome> {
  const row = await lockRequest(client, requestId);
  const employee = await requireUser(client, String(row.user_id));
  const reason = assertCanDecide(actor, {
    id: requestId,
    userId: employee.id,
    status: String(row.status) as RequestStatus,
    managerId: employee.manager?.id ?? null,
  });
  if (reason) throw forbidden(reason);

  if (decision === "approve") {
    await consumeHolds(client, requestId, actor.id);
  } else {
    await releaseHolds(client, requestId, actor.id);
  }
  const status = decision === "approve" ? "approved" : "denied";
  await client.query(
    `UPDATE time_off_requests
     SET status = $2, decision_note = $3, decided_by = $4, decided_at = now(), updated_at = now()
     WHERE id = $1`,
    [requestId, status, note?.trim() || null, actor.id],
  );
  await client.query(`UPDATE approval_tokens SET used_at = now() WHERE request_id = $1 AND used_at IS NULL`, [requestId]);
  await audit(client, {
    actorId: actor.id,
    action: decision === "approve" ? "request.approve" : "request.deny",
    entityType: "time_off_request",
    entityId: requestId,
    details: { note: note?.trim() || null },
  });
  return {
    requestId,
    decision,
    employeeEmail: employee.email,
    employeeName: employee.name,
    leaveType: String(row.leave_name),
    startDate: String(row.start_date).slice(0, 10),
    endDate: String(row.end_date).slice(0, 10),
    portion: row.portion as Portion,
    hours: num(row.hours),
    approverName: actor.name,
    note: note?.trim() || null,
  };
}

async function afterDecision(outcome: DecisionOutcome): Promise<void> {
  try {
    await sendEmail(
      decisionEmail({
        to: outcome.employeeEmail,
        employeeName: outcome.employeeName,
        leaveType: outcome.leaveType,
        startDate: outcome.startDate,
        endDate: outcome.endDate,
        hours: outcome.hours,
        status: outcome.decision === "approve" ? "approved" : "denied",
        decisionNote: outcome.note,
        approverName: outcome.approverName,
      }),
    );
  } catch (error) {
    console.error(error);
  }
  if (outcome.decision !== "approve") return;
  const sync = await syncApprovedTimeOff({
    employeeEmail: outcome.employeeEmail,
    employeeName: outcome.employeeName,
    leaveType: outcome.leaveType,
    startDate: outcome.startDate,
    endDate: outcome.endDate,
    portion: outcome.portion,
    hours: outcome.hours,
    requestId: outcome.requestId,
  });
  await getPool().query(
    `UPDATE time_off_requests SET calendar_event_id = $2, calendar_sync_status = $3, updated_at = now() WHERE id = $1`,
    [outcome.requestId, sync.eventId, sync.status],
  );
}

async function lockRequest(client: PoolClient, requestId: string): Promise<Record<string, unknown>> {
  const result = await client.query(
    `SELECT r.*, lt.name AS leave_name
     FROM time_off_requests r
     JOIN leave_types lt ON lt.id = r.leave_type_id
     WHERE r.id = $1
     FOR UPDATE`,
    [requestId],
  );
  if (!result.rows[0]) throw notFound("Request not found.");
  return result.rows[0];
}

async function releaseHolds(client: PoolClient, requestId: string, actorId: string): Promise<void> {
  const holds = await client.query(
    `SELECT user_id, leave_type_id, year, amount_hours
     FROM balance_ledger WHERE request_id = $1 AND reason = 'pending_hold'`,
    [requestId],
  );
  for (const hold of holds.rows) {
    await insertLedger(client, {
      userId: String(hold.user_id),
      leaveTypeId: String(hold.leave_type_id),
      year: Number(hold.year),
      amountHours: -num(hold.amount_hours),
      reason: "pending_release",
      requestId,
      note: "Pending hold released",
      createdBy: actorId,
    });
  }
}

async function consumeHolds(client: PoolClient, requestId: string, actorId: string): Promise<void> {
  const holds = await client.query(
    `SELECT user_id, leave_type_id, year, amount_hours
     FROM balance_ledger WHERE request_id = $1 AND reason = 'pending_hold'`,
    [requestId],
  );
  for (const hold of holds.rows) {
    const amount = num(hold.amount_hours);
    await insertLedger(client, {
      userId: String(hold.user_id),
      leaveTypeId: String(hold.leave_type_id),
      year: Number(hold.year),
      amountHours: -amount,
      reason: "pending_release",
      requestId,
      note: "Pending hold converted to used time",
      createdBy: actorId,
    });
    await insertLedger(client, {
      userId: String(hold.user_id),
      leaveTypeId: String(hold.leave_type_id),
      year: Number(hold.year),
      amountHours: amount,
      reason: "usage",
      requestId,
      note: "Approved time off",
      createdBy: actorId,
    });
  }
}

async function reverseUsage(client: PoolClient, requestId: string, actorId: string): Promise<void> {
  const usage = await client.query(
    `SELECT user_id, leave_type_id, year, amount_hours
     FROM balance_ledger WHERE request_id = $1 AND reason = 'usage'`,
    [requestId],
  );
  for (const row of usage.rows) {
    await insertLedger(client, {
      userId: String(row.user_id),
      leaveTypeId: String(row.leave_type_id),
      year: Number(row.year),
      amountHours: -num(row.amount_hours),
      reason: "usage",
      requestId,
      note: "Reversed because HR cancelled the approved request",
      createdBy: actorId,
    });
  }
}

function newToken(): { raw: string; hash: string } {
  const raw = randomBytes(32).toString("base64url");
  return { raw, hash: sha256(raw) };
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export async function pendingCount(actor: UserDto): Promise<number> {
  if (actor.role === "employee") return 0;
  if (actor.role === "hr_admin") {
    const result = await getPool().query(`SELECT count(*)::int AS n FROM time_off_requests WHERE status = 'pending'`);
    return Number(result.rows[0].n);
  }
  const result = await getPool().query(
    `SELECT count(*)::int AS n
     FROM time_off_requests r
     JOIN users u ON u.id = r.user_id
     WHERE r.status = 'pending' AND u.manager_id = $1`,
    [actor.id],
  );
  return Number(result.rows[0].n);
}

export function currentYear(): number {
  return yearOf(todayISO());
}
