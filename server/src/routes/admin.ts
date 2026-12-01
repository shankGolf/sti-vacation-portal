import { Router } from "express";
import { z } from "zod";
import { getPool, withTx } from "../db";
import type { Cadence } from "../domain/accrual";
import { isISODate, todayISO, yearOf } from "../domain/dates";
import { badRequest, forbidden } from "../errors";
import { asyncHandler, parseBody, requireHr, requireUser, type AuthedRequest } from "../middleware";
import { listPolicies, mapPolicy, runAccruals } from "../services/accrualRun";
import { audit } from "../services/audit";
import { balancesForUser, getBalance, insertLedger, listLedger } from "../services/balances";
import { getUserById, listLeaveTypes, listUsers, requireUser as requirePerson } from "../services/directory";
import { importBalances, importEmployees, payrollCsv, payrollRows } from "../services/importExport";
import { getConfig } from "../config";

const day = z.string().refine(isISODate, "Use a real date.");
const cadence = z.enum(["annual", "monthly", "semimonthly", "biweekly"]);

export function directoryRouter(): Router {
  const router = Router();
  router.use(requireUser);
  router.get(
    "/",
    asyncHandler(async (_req, res) => {
      const pool = getPool();
      const [sites, departments, leaveTypes, holidays] = await Promise.all([
        pool.query(`SELECT id, name, code, kind, city, address, active FROM sites ORDER BY kind, name`),
        pool.query(`SELECT id, name, code, active FROM departments ORDER BY name`),
        listLeaveTypes(pool, true),
        pool.query(
          `SELECT h.id, h.name, h.holiday_date::text AS holiday_date, h.site_id, s.name AS site_name
           FROM holidays h LEFT JOIN sites s ON s.id = h.site_id
           ORDER BY h.holiday_date`,
        ),
      ]);
      res.json({
        sites: sites.rows,
        departments: departments.rows,
        leaveTypes,
        holidays: holidays.rows.map((row) => ({
          id: row.id,
          name: row.name,
          date: String(row.holiday_date).slice(0, 10),
          siteId: row.site_id,
          siteName: row.site_name,
        })),
        policies: (await listPolicies(pool)).filter((policy) => policy.active),
      });
    }),
  );
  return router;
}

export function balanceRouter(): Router {
  const router = Router();
  router.use(requireUser);

  router.get(
    "/me",
    asyncHandler(async (req, res) => {
      const user = (req as AuthedRequest).user;
      const year = queryYear(req.query.year, yearOf(todayISO()));
      res.json(await balancePayload(user.id, year));
    }),
  );

  router.get(
    "/:userId",
    asyncHandler(async (req, res) => {
      const actor = (req as AuthedRequest).user;
      const person = await requirePerson(getPool(), req.params.userId);
      if (actor.id !== person.id && actor.role !== "hr_admin" && person.manager?.id !== actor.id) {
        throw forbidden("You can view your own balance, your team's, or everyone if you are HR.");
      }
      const year = queryYear(req.query.year, yearOf(todayISO()));
      res.json(await balancePayload(person.id, year));
    }),
  );

  return router;
}

export function adminRouter(): Router {
  const router = Router();
  router.use(requireUser, requireHr);

  router.get(
    "/users",
    asyncHandler(async (_req, res) => {
      res.json({ users: await listUsers(getPool()) });
    }),
  );

  router.patch(
    "/users/:id",
    asyncHandler(async (req, res) => {
      const actor = (req as AuthedRequest).user;
      const body = parseBody(
        z.object({
          name: z.string().min(1).max(120),
          role: z.enum(["employee", "manager", "hr_admin"]),
          siteId: z.string().uuid().nullable(),
          departmentId: z.string().uuid().nullable(),
          managerId: z.string().uuid().nullable(),
          employeeNumber: z.string().max(40).nullable(),
          phone: z.string().max(40).nullable(),
          active: z.boolean(),
        }),
        req.body,
      );
      if (actor.id === req.params.id && (!body.active || body.role !== "hr_admin")) {
        throw badRequest("You cannot deactivate yourself or remove your own HR access.");
      }
      if (body.managerId === req.params.id) throw badRequest("A person cannot be their own manager.");
      if (body.managerId && (await managerCycle(req.params.id, body.managerId))) {
        throw badRequest("That manager would create a reporting loop.");
      }
      await getPool().query(
        `UPDATE users
         SET name = $2, role = $3, site_id = $4, department_id = $5, manager_id = $6,
             employee_number = $7, phone = $8, active = $9, updated_at = now()
         WHERE id = $1`,
        [
          req.params.id,
          body.name.trim(),
          body.role,
          body.siteId,
          body.departmentId,
          body.managerId,
          body.employeeNumber?.trim() || null,
          body.phone?.trim() || null,
          body.active,
        ],
      );
      await audit(getPool(), {
        actorId: actor.id,
        action: "user.update",
        entityType: "user",
        entityId: req.params.id,
        details: { role: body.role, active: body.active, managerId: body.managerId },
      });
      res.json({ user: await requirePerson(getPool(), req.params.id) });
    }),
  );

  router.post(
    "/sites",
    asyncHandler(async (req, res) => {
      const body = parseBody(siteBody, req.body);
      const result = await getPool().query(
        `INSERT INTO sites (name, code, kind, city, address) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [body.name.trim(), body.code.trim().toUpperCase(), body.kind, body.city?.trim() || null, body.address?.trim() || null],
      );
      await audit(getPool(), {
        actorId: (req as AuthedRequest).user.id,
        action: "site.create",
        entityType: "site",
        entityId: String(result.rows[0].id),
        details: { code: body.code },
      });
      res.status(201).json({ site: result.rows[0] });
    }),
  );

  router.patch(
    "/sites/:id",
    asyncHandler(async (req, res) => {
      const body = parseBody(siteBody.extend({ active: z.boolean() }), req.body);
      const result = await getPool().query(
        `UPDATE sites SET name=$2, code=$3, kind=$4, city=$5, address=$6, active=$7 WHERE id=$1 RETURNING *`,
        [req.params.id, body.name.trim(), body.code.trim().toUpperCase(), body.kind, body.city?.trim() || null, body.address?.trim() || null, body.active],
      );
      if (!result.rows[0]) throw badRequest("Site not found.");
      res.json({ site: result.rows[0] });
    }),
  );

  router.post(
    "/departments",
    asyncHandler(async (req, res) => {
      const body = parseBody(z.object({ name: z.string().min(1).max(80), code: z.string().min(1).max(20) }), req.body);
      const result = await getPool().query(
        `INSERT INTO departments (name, code) VALUES ($1, $2) RETURNING *`,
        [body.name.trim(), body.code.trim().toUpperCase()],
      );
      res.status(201).json({ department: result.rows[0] });
    }),
  );

  router.patch(
    "/departments/:id",
    asyncHandler(async (req, res) => {
      const body = parseBody(
        z.object({ name: z.string().min(1).max(80), code: z.string().min(1).max(20), active: z.boolean() }),
        req.body,
      );
      const result = await getPool().query(
        `UPDATE departments SET name=$2, code=$3, active=$4 WHERE id=$1 RETURNING *`,
        [req.params.id, body.name.trim(), body.code.trim().toUpperCase(), body.active],
      );
      if (!result.rows[0]) throw badRequest("Department not found.");
      res.json({ department: result.rows[0] });
    }),
  );

  router.post(
    "/leave-types",
    asyncHandler(async (req, res) => {
      const body = parseBody(leaveBody, req.body);
      const result = await getPool().query(
        `INSERT INTO leave_types (code, name, paid, requires_balance, color, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [body.code.trim().toUpperCase(), body.name.trim(), body.paid, body.requiresBalance, body.color, body.sortOrder],
      );
      res.status(201).json({ leaveType: result.rows[0] });
    }),
  );

  router.patch(
    "/leave-types/:id",
    asyncHandler(async (req, res) => {
      const body = parseBody(leaveBody.extend({ active: z.boolean() }), req.body);
      const result = await getPool().query(
        `UPDATE leave_types
         SET code=$2, name=$3, paid=$4, requires_balance=$5, color=$6, sort_order=$7, active=$8
         WHERE id=$1 RETURNING *`,
        [req.params.id, body.code.trim().toUpperCase(), body.name.trim(), body.paid, body.requiresBalance, body.color, body.sortOrder, body.active],
      );
      if (!result.rows[0]) throw badRequest("Leave type not found.");
      res.json({ leaveType: result.rows[0] });
    }),
  );

  router.get(
    "/policies",
    asyncHandler(async (_req, res) => {
      res.json({ policies: await listPolicies(getPool()) });
    }),
  );

  router.post(
    "/policies",
    asyncHandler(async (req, res) => {
      const body = parseBody(policyBody, req.body);
      assertPolicy(body);
      const result = await getPool().query(
        `INSERT INTO accrual_policies
          (leave_type_id, name, cadence, hours_per_grant, cap_hours, carryover_max_hours, grant_month, grant_day, anchor_date, active)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,true) RETURNING *`,
        policyValues(body),
      );
      await audit(getPool(), {
        actorId: (req as AuthedRequest).user.id,
        action: "policy.create",
        entityType: "accrual_policy",
        entityId: String(result.rows[0].id),
      });
      res.status(201).json({ policy: mapPolicy(result.rows[0]) });
    }),
  );

  router.patch(
    "/policies/:id",
    asyncHandler(async (req, res) => {
      const body = parseBody(policyBody.extend({ active: z.boolean() }), req.body);
      assertPolicy(body);
      const result = await getPool().query(
        `UPDATE accrual_policies
         SET leave_type_id=$2, name=$3, cadence=$4, hours_per_grant=$5, cap_hours=$6, carryover_max_hours=$7,
             grant_month=$8, grant_day=$9, anchor_date=$10, active=$11, updated_at=now()
         WHERE id=$1 RETURNING *`,
        [req.params.id, ...policyValues(body), body.active],
      );
      if (!result.rows[0]) throw badRequest("Policy not found.");
      await audit(getPool(), {
        actorId: (req as AuthedRequest).user.id,
        action: "policy.update",
        entityType: "accrual_policy",
        entityId: req.params.id,
        details: { cadence: body.cadence, hoursPerGrant: body.hoursPerGrant, capHours: body.capHours },
      });
      res.json({ policy: mapPolicy(result.rows[0]) });
    }),
  );

  router.post(
    "/holidays",
    asyncHandler(async (req, res) => {
      const body = parseBody(
        z.object({ name: z.string().min(1).max(120), date: day, siteId: z.string().uuid().nullable().optional() }),
        req.body,
      );
      const result = await getPool().query(
        `INSERT INTO holidays (name, holiday_date, site_id) VALUES ($1, $2, $3) RETURNING id`,
        [body.name.trim(), body.date, body.siteId || null],
      );
      await audit(getPool(), {
        actorId: (req as AuthedRequest).user.id,
        action: "holiday.create",
        entityType: "holiday",
        entityId: String(result.rows[0].id),
        details: body,
      });
      res.status(201).json({ id: result.rows[0].id });
    }),
  );

  router.delete(
    "/holidays/:id",
    asyncHandler(async (req, res) => {
      await getPool().query(`DELETE FROM holidays WHERE id = $1`, [req.params.id]);
      await audit(getPool(), {
        actorId: (req as AuthedRequest).user.id,
        action: "holiday.delete",
        entityType: "holiday",
        entityId: req.params.id,
      });
      res.json({ ok: true });
    }),
  );

  router.post(
    "/adjustments",
    asyncHandler(async (req, res) => {
      const body = parseBody(
        z.object({
          userId: z.string().uuid(),
          leaveTypeId: z.string().uuid(),
          year: z.number().int().min(2000).max(2100),
          hours: z.number().min(-500).max(500),
          note: z.string().min(3).max(500),
        }),
        req.body,
      );
      if (Math.abs(body.hours) < 0.01) throw badRequest("Enter hours to add or subtract.");
      const actor = (req as AuthedRequest).user;
      await withTx(async (client) => {
        await insertLedger(client, {
          userId: body.userId,
          leaveTypeId: body.leaveTypeId,
          year: body.year,
          amountHours: body.hours,
          reason: "adjustment",
          note: body.note.trim(),
          createdBy: actor.id,
        });
        await audit(client, {
          actorId: actor.id,
          action: "balance.adjust",
          entityType: "balance",
          entityId: body.userId,
          details: body,
        });
      });
      const balance = await getBalance(getPool(), body.userId, body.leaveTypeId, body.year);
      res.json({ balance });
    }),
  );

  router.get(
    "/ledger",
    asyncHandler(async (req, res) => {
      const userId = String(req.query.userId || "");
      if (!/^[0-9a-f-]{36}$/i.test(userId)) throw badRequest("Choose a person.");
      const year = req.query.year ? queryYear(req.query.year, 0) : undefined;
      res.json({ entries: await listLedger(getPool(), userId, year || undefined) });
    }),
  );

  router.post(
    "/import/employees",
    asyncHandler(async (req, res) => {
      const body = parseBody(z.object({ csv: z.string().min(1).max(2_000_000) }), req.body);
      const result = await importEmployees((req as AuthedRequest).user.id, body.csv, getConfig().hostedDomain);
      res.json(result);
    }),
  );

  router.post(
    "/import/balances",
    asyncHandler(async (req, res) => {
      const body = parseBody(z.object({ csv: z.string().min(1).max(2_000_000) }), req.body);
      const result = await importBalances((req as AuthedRequest).user.id, body.csv);
      res.json(result);
    }),
  );

  router.get(
    "/payroll",
    asyncHandler(async (req, res) => {
      const from = String(req.query.from || "");
      const to = String(req.query.to || "");
      const rows = await payrollRows(from, to);
      if (req.path.endsWith(".csv") || req.query.format === "csv") {
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="sti-time-off-${from}-to-${to}.csv"`);
        res.send(payrollCsv(rows));
        return;
      }
      res.json({ rows });
    }),
  );

  router.get(
    "/audit",
    asyncHandler(async (_req, res) => {
      const result = await getPool().query(
        `SELECT a.id, a.action, a.entity_type, a.entity_id, a.details, a.created_at, u.name AS actor_name
         FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
         ORDER BY a.created_at DESC LIMIT 200`,
      );
      res.json({
        entries: result.rows.map((row) => ({
          id: row.id,
          action: row.action,
          entityType: row.entity_type,
          entityId: row.entity_id,
          details: row.details,
          createdAt: new Date(row.created_at as string).toISOString(),
          actorName: row.actor_name,
        })),
      });
    }),
  );

  router.post(
    "/accrual/run",
    asyncHandler(async (req, res) => {
      const body = parseBody(z.object({ asOf: day }), req.body);
      const result = await runAccruals((req as AuthedRequest).user.id, body.asOf);
      res.json(result);
    }),
  );

  return router;
}

const siteBody = z.object({
  name: z.string().min(1).max(120),
  code: z.string().min(1).max(20),
  kind: z.enum(["site", "jobsite"]),
  city: z.string().max(80).nullable().optional(),
  address: z.string().max(200).nullable().optional(),
});

const leaveBody = z.object({
  code: z.string().min(1).max(20),
  name: z.string().min(1).max(80),
  paid: z.boolean(),
  requiresBalance: z.boolean(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a hex color like #1D6A8A."),
  sortOrder: z.number().int().min(0).max(100),
});

const policyBody = z.object({
  leaveTypeId: z.string().uuid(),
  name: z.string().min(1).max(120),
  cadence: cadence,
  hoursPerGrant: z.number().min(0).max(400),
  capHours: z.number().min(0).max(2000).nullable(),
  carryoverMaxHours: z.number().min(0).max(2000).nullable(),
  grantMonth: z.number().int().min(1).max(12).nullable(),
  grantDay: z.number().int().min(1).max(28).nullable(),
  anchorDate: z.string().nullable(),
});

function assertPolicy(body: z.infer<typeof policyBody>): void {
  if (body.cadence === "biweekly" && (!body.anchorDate || !isISODate(body.anchorDate))) {
    throw badRequest("Biweekly accrual needs an anchor date (the first grant date).");
  }
  if (body.cadence === "annual" && (body.grantMonth == null || body.grantDay == null)) {
    throw badRequest("Annual accrual needs the month and day the grant posts.");
  }
}

function policyValues(body: z.infer<typeof policyBody>): unknown[] {
  return [
    body.leaveTypeId,
    body.name.trim(),
    body.cadence as Cadence,
    body.hoursPerGrant,
    body.capHours,
    body.carryoverMaxHours,
    body.grantMonth,
    body.grantDay,
    body.cadence === "biweekly" ? body.anchorDate : null,
  ];
}

async function balancePayload(userId: string, year: number) {
  const pool = getPool();
  const types = await listLeaveTypes(pool, true);
  const [balances, entries, person] = await Promise.all([
    balancesForUser(pool, userId, year, types),
    listLedger(pool, userId, year),
    getUserById(pool, userId),
  ]);
  return { year, user: person, balances, entries };
}

function queryYear(value: unknown, fallback: number): number {
  const year = Number(value ?? fallback);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw badRequest("That year is not valid.");
  return year;
}

async function managerCycle(userId: string, managerId: string): Promise<boolean> {
  let cursor: string | null = managerId;
  const seen = new Set<string>();
  while (cursor) {
    if (cursor === userId) return true;
    if (seen.has(cursor)) return true;
    seen.add(cursor);
    const result: { rows: Array<{ manager_id: string | null }> } = await getPool().query(
      `SELECT manager_id FROM users WHERE id = $1`,
      [cursor],
    );
    cursor = result.rows[0]?.manager_id ?? null;
  }
  return false;
}
