import type { Db } from "../db";
import { num } from "../db";
import { round2 } from "../domain/accrual";
import type { LeaveTypeDto } from "./directory";

export type LedgerReason =
  | "carryover"
  | "carry_out"
  | "accrual"
  | "usage"
  | "pending_hold"
  | "pending_release"
  | "adjustment"
  | "import"
  | "forfeiture";

export type BalanceSnapshot = {
  leaveTypeId: string;
  year: number;
  accrued: number;
  carried: number;
  carriedOut: number;
  adjustments: number;
  used: number;
  pending: number;
  forfeited: number;
  bank: number;
  available: number;
};

export type LedgerEntry = {
  id: string;
  year: number;
  amountHours: number;
  reason: LedgerReason;
  note: string | null;
  requestId: string | null;
  createdBy: string | null;
  createdAt: string;
  leaveTypeId: string;
};

export async function getBalance(db: Db, userId: string, leaveTypeId: string, year: number): Promise<BalanceSnapshot> {
  const result = await db.query(
    `SELECT reason, COALESCE(SUM(amount_hours), 0) AS amount
     FROM balance_ledger
     WHERE user_id = $1 AND leave_type_id = $2 AND year = $3
     GROUP BY reason`,
    [userId, leaveTypeId, year],
  );
  const by: Record<string, number> = {};
  for (const row of result.rows) by[String(row.reason)] = num(row.amount);
  const accrued = by.accrual ?? 0;
  const carried = by.carryover ?? 0;
  const carriedOut = round2(-(by.carry_out ?? 0));
  const adjustments = round2((by.adjustment ?? 0) + (by.import ?? 0));
  const used = round2(-(by.usage ?? 0));
  const pending = round2(-((by.pending_hold ?? 0) + (by.pending_release ?? 0)));
  const forfeited = round2(-(by.forfeiture ?? 0));
  const bank = round2(carried + accrued + adjustments - used - forfeited - carriedOut);
  const available = round2(bank - pending);
  return {
    leaveTypeId,
    year,
    accrued,
    carried,
    carriedOut,
    adjustments,
    used,
    pending,
    forfeited,
    bank,
    available,
  };
}

export async function balancesForUser(
  db: Db,
  userId: string,
  year: number,
  types: LeaveTypeDto[],
): Promise<Array<BalanceSnapshot & { leaveType: LeaveTypeDto }>> {
  const tracked = types.filter((type) => type.requiresBalance);
  const snapshots = await Promise.all(tracked.map((type) => getBalance(db, userId, type.id, year)));
  return snapshots.map((snapshot, index) => ({ ...snapshot, leaveType: tracked[index] }));
}

export async function insertLedger(
  db: Db,
  input: {
    userId: string;
    leaveTypeId: string;
    year: number;
    amountHours: number;
    reason: LedgerReason;
    requestId?: string | null;
    note?: string | null;
    createdBy?: string | null;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO balance_ledger
      (user_id, leave_type_id, year, amount_hours, reason, request_id, note, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      input.userId,
      input.leaveTypeId,
      input.year,
      round2(input.amountHours),
      input.reason,
      input.requestId ?? null,
      input.note ?? null,
      input.createdBy ?? null,
    ],
  );
}

export async function listLedger(db: Db, userId: string, year?: number): Promise<LedgerEntry[]> {
  const params: unknown[] = [userId];
  let sql = `SELECT id, year, amount_hours, reason, note, request_id, created_by, created_at, leave_type_id
             FROM balance_ledger WHERE user_id = $1`;
  if (year) {
    params.push(year);
    sql += ` AND year = $2`;
  }
  sql += ` ORDER BY created_at DESC, id DESC LIMIT 400`;
  const result = await db.query(sql, params);
  return result.rows.map((row) => ({
    id: String(row.id),
    year: Number(row.year),
    amountHours: num(row.amount_hours),
    reason: row.reason as LedgerReason,
    note: (row.note as string | null) ?? null,
    requestId: (row.request_id as string | null) ?? null,
    createdBy: (row.created_by as string | null) ?? null,
    createdAt: new Date(row.created_at as string).toISOString(),
    leaveTypeId: String(row.leave_type_id),
  }));
}
