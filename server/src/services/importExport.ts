import type { PoolClient } from "pg";
import { getPool, withTx } from "../db";
import { importDelta } from "../domain/accrual";
import type { Role } from "../domain/approval";
import { csvObjects, toCsv } from "../domain/csv";
import { isISODate } from "../domain/dates";
import { badRequest } from "../errors";
import { audit } from "./audit";
import { getBalance, insertLedger } from "./balances";
import { getUserByEmail } from "./directory";

export type RowError = { line: number; message: string };

const ROLES: Role[] = ["employee", "manager", "hr_admin"];

export async function importEmployees(
  actorId: string,
  csv: string,
  hostedDomain: string,
): Promise<{ created: number; updated: number; errors: RowError[] }> {
  const records = csvObjects(csv);
  if (records.length === 0) throw badRequest("The CSV has no data rows.");
  return withTx(async (client) => {
    const errors: RowError[] = [];
    let created = 0;
    let updated = 0;
    const staged: Array<{ line: number; email: string; managerEmail: string }> = [];

    for (let index = 0; index < records.length; index += 1) {
      const line = index + 2;
      const row = records[index];
      try {
        await client.query("SAVEPOINT import_row");
        const email = (row.email || "").toLowerCase();
        if (!email.endsWith(`@${hostedDomain}`)) {
          throw new Error(`Email must be @${hostedDomain}.`);
        }
        const name = row.name?.trim();
        if (!name) throw new Error("Name is required.");
        const role = (row.role || "employee").trim() as Role;
        if (!ROLES.includes(role)) throw new Error("Role must be employee, manager, or hr_admin.");
        const site = await lookupCode(client, "sites", row.site_code);
        const department = await lookupCode(client, "departments", row.department_code);
        const active = parseActive(row.active);
        const existing = await client.query(`SELECT id FROM users WHERE lower(email) = $1`, [email]);
        if (existing.rows[0]) {
          await client.query(
            `UPDATE users
             SET name = $2, role = $3, site_id = COALESCE($4, site_id), department_id = COALESCE($5, department_id),
                 employee_number = COALESCE(NULLIF($6, ''), employee_number), active = $7, updated_at = now()
             WHERE id = $1`,
            [existing.rows[0].id, name, role, site, department, row.employee_number || "", active],
          );
          updated += 1;
        } else {
          if (!site || !department) throw new Error("New people need a site_code and a department_code.");
          await client.query(
            `INSERT INTO users (email, name, role, site_id, department_id, employee_number, active)
             VALUES ($1, $2, $3, $4, $5, NULLIF($6, ''), $7)`,
            [email, name, role, site, department, row.employee_number || "", active],
          );
          created += 1;
        }
        staged.push({ line, email, managerEmail: (row.manager_email || "").toLowerCase() });
        await client.query("RELEASE SAVEPOINT import_row");
      } catch (error) {
        await client.query("ROLLBACK TO SAVEPOINT import_row");
        errors.push({ line, message: error instanceof Error ? error.message : "Could not import this row." });
      }
    }

    for (const item of staged) {
      if (!item.managerEmail) continue;
      try {
        await client.query("SAVEPOINT manager_row");
        if (item.managerEmail === item.email) throw new Error("A person cannot be their own manager.");
        const manager = await client.query(`SELECT id FROM users WHERE lower(email) = $1`, [item.managerEmail]);
        if (!manager.rows[0]) throw new Error(`Manager ${item.managerEmail} was not found.`);
        await client.query(`UPDATE users SET manager_id = $2, updated_at = now() WHERE lower(email) = $1`, [
          item.email,
          manager.rows[0].id,
        ]);
        await client.query("RELEASE SAVEPOINT manager_row");
      } catch (error) {
        await client.query("ROLLBACK TO SAVEPOINT manager_row");
        errors.push({
          line: item.line,
          message: error instanceof Error ? error.message : "Could not assign the manager.",
        });
      }
    }

    await audit(client, {
      actorId,
      action: "import.employees",
      entityType: "user",
      details: { created, updated, errors: errors.length },
    });
    return { created, updated, errors };
  });
}

export async function importBalances(
  actorId: string,
  csv: string,
): Promise<{ adjusted: number; unchanged: number; errors: RowError[] }> {
  const records = csvObjects(csv);
  if (records.length === 0) throw badRequest("The CSV has no data rows.");
  return withTx(async (client) => {
    const errors: RowError[] = [];
    let adjusted = 0;
    let unchanged = 0;
    for (let index = 0; index < records.length; index += 1) {
      const line = index + 2;
      const row = records[index];
      try {
        await client.query("SAVEPOINT bal_row");
        const email = (row.email || "").toLowerCase();
        const user = await getUserByEmail(client, email);
        if (!user) throw new Error(`No person with email ${email}.`);
        const typeResult = await client.query(`SELECT id, name FROM leave_types WHERE lower(code) = lower($1)`, [
          row.leave_type_code || "",
        ]);
        if (!typeResult.rows[0]) throw new Error(`Unknown leave type code ${row.leave_type_code}.`);
        const year = Number(row.year);
        if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new Error("Year is not valid.");
        const target = Number(row.hours);
        if (Number.isNaN(target)) throw new Error("Hours must be a number. Use the available balance you want them to have.");
        const current = await getBalance(client, user.id, String(typeResult.rows[0].id), year);
        const delta = importDelta(current.available, target);
        if (Math.abs(delta) < 0.009) {
          unchanged += 1;
        } else {
          await insertLedger(client, {
            userId: user.id,
            leaveTypeId: String(typeResult.rows[0].id),
            year,
            amountHours: delta,
            reason: "import",
            note: row.note?.trim() || `CSV import set available balance to ${target}`,
            createdBy: actorId,
          });
          adjusted += 1;
        }
        await client.query("RELEASE SAVEPOINT bal_row");
      } catch (error) {
        await client.query("ROLLBACK TO SAVEPOINT bal_row");
        errors.push({ line, message: error instanceof Error ? error.message : "Could not import this row." });
      }
    }
    await audit(client, {
      actorId,
      action: "import.balances",
      entityType: "balance",
      details: { adjusted, unchanged, errors: errors.length },
    });
    return { adjusted, unchanged, errors };
  });
}

export async function payrollRows(from: string, to: string): Promise<Array<Record<string, string | number | null>>> {
  if (!isISODate(from) || !isISODate(to)) throw badRequest("Use start and end dates as YYYY-MM-DD.");
  const result = await getPool().query(
    `SELECT u.employee_number, u.name, u.email, s.name AS site, d.name AS department,
            lt.name AS leave_type, lt.code AS leave_code, lt.paid,
            r.start_date::text AS start_date, r.end_date::text AS end_date,
            r.portion, r.hours, r.status, r.decided_at, r.decision_note
     FROM time_off_requests r
     JOIN users u ON u.id = r.user_id
     JOIN leave_types lt ON lt.id = r.leave_type_id
     LEFT JOIN sites s ON s.id = u.site_id
     LEFT JOIN departments d ON d.id = u.department_id
     WHERE r.status = 'approved' AND r.start_date <= $2 AND r.end_date >= $1
     ORDER BY r.start_date, u.name`,
    [from, to],
  );
  return result.rows.map((row) => ({
    employee_number: row.employee_number,
    name: row.name,
    email: row.email,
    site: row.site,
    department: row.department,
    leave_type: row.leave_type,
    leave_code: row.leave_code,
    paid: row.paid ? "yes" : "no",
    start_date: String(row.start_date).slice(0, 10),
    end_date: String(row.end_date).slice(0, 10),
    portion: row.portion,
    hours: row.hours,
    status: row.status,
    approved_at: row.decided_at ? new Date(row.decided_at as string).toISOString() : "",
    decision_note: row.decision_note,
  }));
}

export function payrollCsv(rows: Array<Record<string, string | number | null>>): string {
  const headers = [
    "employee_number",
    "name",
    "email",
    "site",
    "department",
    "leave_type",
    "leave_code",
    "paid",
    "start_date",
    "end_date",
    "portion",
    "hours",
    "status",
    "approved_at",
    "decision_note",
  ];
  return toCsv(
    headers,
    rows.map((row) => headers.map((header) => row[header])),
  );
}

async function lookupCode(client: PoolClient, table: "sites" | "departments", code: string | undefined): Promise<string | null> {
  if (!code?.trim()) return null;
  const result = await client.query(`SELECT id FROM ${table} WHERE lower(code) = lower($1)`, [code.trim()]);
  if (!result.rows[0]) throw new Error(`Unknown ${table === "sites" ? "site" : "department"} code ${code}.`);
  return String(result.rows[0].id);
}

function parseActive(value: string | undefined): boolean {
  if (value == null || value.trim() === "") return true;
  const normalized = value.trim().toLowerCase();
  if (["true", "yes", "y", "1", "active"].includes(normalized)) return true;
  if (["false", "no", "n", "0", "inactive"].includes(normalized)) return false;
  throw new Error("Active must be yes or no.");
}
