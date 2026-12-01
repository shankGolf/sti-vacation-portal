import type { Db } from "../db";
import type { Role } from "../domain/approval";
import { notFound } from "../errors";

export type UserDto = {
  id: string;
  email: string;
  name: string;
  role: Role;
  employeeNumber: string | null;
  phone: string | null;
  active: boolean;
  googleLinked: boolean;
  site: { id: string; name: string; code: string; kind: string } | null;
  department: { id: string; name: string; code: string } | null;
  manager: { id: string; name: string; email: string } | null;
};

const USER_SQL = `
  SELECT u.id, u.email, u.name, u.role, u.employee_number, u.phone, u.active,
         u.google_sub,
         s.id AS site_id, s.name AS site_name, s.code AS site_code, s.kind AS site_kind,
         d.id AS department_id, d.name AS department_name, d.code AS department_code,
         m.id AS manager_id, m.name AS manager_name, m.email AS manager_email
  FROM users u
  LEFT JOIN sites s ON s.id = u.site_id
  LEFT JOIN departments d ON d.id = u.department_id
  LEFT JOIN users m ON m.id = u.manager_id
`;

export function mapUser(row: Record<string, unknown>): UserDto {
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    role: row.role as Role,
    employeeNumber: (row.employee_number as string | null) ?? null,
    phone: (row.phone as string | null) ?? null,
    active: Boolean(row.active),
    googleLinked: Boolean(row.google_sub),
    site: row.site_id
      ? {
          id: String(row.site_id),
          name: String(row.site_name),
          code: String(row.site_code),
          kind: String(row.site_kind),
        }
      : null,
    department: row.department_id
      ? { id: String(row.department_id), name: String(row.department_name), code: String(row.department_code) }
      : null,
    manager: row.manager_id
      ? { id: String(row.manager_id), name: String(row.manager_name), email: String(row.manager_email) }
      : null,
  };
}

export async function getUserById(db: Db, id: string): Promise<UserDto | null> {
  const result = await db.query(`${USER_SQL} WHERE u.id = $1`, [id]);
  return result.rows[0] ? mapUser(result.rows[0]) : null;
}

export async function requireUser(db: Db, id: string): Promise<UserDto> {
  const user = await getUserById(db, id);
  if (!user) throw notFound("Person not found.");
  return user;
}

export async function getUserByEmail(db: Db, email: string): Promise<UserDto | null> {
  const result = await db.query(`${USER_SQL} WHERE lower(u.email) = lower($1)`, [email]);
  return result.rows[0] ? mapUser(result.rows[0]) : null;
}

export async function listUsers(db: Db): Promise<UserDto[]> {
  const result = await db.query(`${USER_SQL} ORDER BY u.name`);
  return result.rows.map(mapUser);
}

export async function listHrAdmins(db: Db): Promise<UserDto[]> {
  const result = await db.query(`${USER_SQL} WHERE u.role = 'hr_admin' AND u.active = true ORDER BY u.name`);
  return result.rows.map(mapUser);
}

export type LeaveTypeDto = {
  id: string;
  code: string;
  name: string;
  paid: boolean;
  requiresBalance: boolean;
  color: string;
  active: boolean;
  sortOrder: number;
};

export function mapLeaveType(row: Record<string, unknown>): LeaveTypeDto {
  return {
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    paid: Boolean(row.paid),
    requiresBalance: Boolean(row.requires_balance),
    color: String(row.color),
    active: Boolean(row.active),
    sortOrder: Number(row.sort_order),
  };
}

export async function listLeaveTypes(db: Db, includeInactive = false): Promise<LeaveTypeDto[]> {
  const result = await db.query(
    `SELECT * FROM leave_types ${includeInactive ? "" : "WHERE active = true"} ORDER BY sort_order, name`,
  );
  return result.rows.map(mapLeaveType);
}

export async function getLeaveType(db: Db, id: string): Promise<LeaveTypeDto | null> {
  const result = await db.query(`SELECT * FROM leave_types WHERE id = $1`, [id]);
  return result.rows[0] ? mapLeaveType(result.rows[0]) : null;
}
