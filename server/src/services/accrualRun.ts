import type { PoolClient } from "pg";
import { num, withTx, type Db } from "../db";
import {
  accrualDelta,
  computeCarryover,
  expectedAccrualHours,
  grantWithCap,
  round2,
  type Cadence,
} from "../domain/accrual";
import { yearOf } from "../domain/dates";
import { audit } from "./audit";
import { getBalance, insertLedger } from "./balances";

export type PolicyRow = {
  id: string;
  leaveTypeId: string;
  name: string;
  cadence: Cadence;
  hoursPerGrant: number;
  capHours: number | null;
  carryoverMaxHours: number | null;
  grantMonth: number | null;
  grantDay: number | null;
  anchorDate: string | null;
  active: boolean;
};

export function mapPolicy(row: Record<string, unknown>): PolicyRow {
  return {
    id: String(row.id),
    leaveTypeId: String(row.leave_type_id),
    name: String(row.name),
    cadence: row.cadence as Cadence,
    hoursPerGrant: num(row.hours_per_grant),
    capHours: row.cap_hours == null ? null : num(row.cap_hours),
    carryoverMaxHours: row.carryover_max_hours == null ? null : num(row.carryover_max_hours),
    grantMonth: row.grant_month == null ? null : Number(row.grant_month),
    grantDay: row.grant_day == null ? null : Number(row.grant_day),
    anchorDate: (row.anchor_date as string | null) ?? null,
    active: Boolean(row.active),
  };
}

export async function listPolicies(db: Db): Promise<PolicyRow[]> {
  const result = await db.query(
    `SELECT * FROM accrual_policies ORDER BY active DESC, name`,
  );
  return result.rows.map(mapPolicy);
}

export type AccrualRunResult = {
  asOf: string;
  year: number;
  people: number;
  grantsPosted: number;
  hoursGranted: number;
  hoursForfeited: number;
  yearsOpened: number;
};

export async function runAccruals(actorId: string | null, asOf: string): Promise<AccrualRunResult> {
  return withTx((client) => runAccrualsInTx(client, actorId, asOf));
}

export async function runAccrualsInTx(client: PoolClient, actorId: string | null, asOf: string): Promise<AccrualRunResult> {
  const year = yearOf(asOf);
  const policies = (await listPolicies(client)).filter((policy) => policy.active);
  const people = await client.query(`SELECT id FROM users WHERE active = true`);
  const summary: AccrualRunResult = {
    asOf,
    year,
    people: people.rows.length,
    grantsPosted: 0,
    hoursGranted: 0,
    hoursForfeited: 0,
    yearsOpened: 0,
  };

  for (const person of people.rows) {
    for (const policy of policies) {
      const opened = await ensureYearOpen(client, String(person.id), policy, year, actorId);
      if (opened) summary.yearsOpened += 1;
      const balance = await getBalance(client, String(person.id), policy.leaveTypeId, year);
      const expected = expectedAccrualHours({
        cadence: policy.cadence,
        year,
        asOf,
        hoursPerGrant: policy.hoursPerGrant,
        anchorDate: policy.anchorDate,
        grantMonth: policy.grantMonth,
        grantDay: policy.grantDay,
      });
      const delta = accrualDelta(balance.accrued, expected);
      if (delta <= 0.009) continue;
      const split = grantWithCap(balance.bank, delta, policy.capHours);
      await insertLedger(client, {
        userId: String(person.id),
        leaveTypeId: policy.leaveTypeId,
        year,
        amountHours: delta,
        reason: "accrual",
        note: `${policy.name} through ${asOf}`,
        createdBy: actorId,
      });
      if (split.forfeited > 0.009) {
        await insertLedger(client, {
          userId: String(person.id),
          leaveTypeId: policy.leaveTypeId,
          year,
          amountHours: -split.forfeited,
          reason: "forfeiture",
          note: `Above the ${policy.capHours} hour cap`,
          createdBy: actorId,
        });
      }
      summary.grantsPosted += 1;
      summary.hoursGranted = round2(summary.hoursGranted + split.granted);
      summary.hoursForfeited = round2(summary.hoursForfeited + split.forfeited);
    }
  }

  await audit(client, {
    actorId,
    action: "accrual.run",
    entityType: "accrual",
    details: summary,
  });
  return summary;
}

async function ensureYearOpen(
  client: PoolClient,
  userId: string,
  policy: PolicyRow,
  year: number,
  actorId: string | null,
): Promise<boolean> {
  const existing = await client.query(
    `SELECT 1 FROM balance_ledger
     WHERE user_id = $1 AND leave_type_id = $2 AND year = $3 AND reason = 'carryover'
     LIMIT 1`,
    [userId, policy.leaveTypeId, year],
  );
  if (existing.rowCount) return false;

  const prior = await getBalance(client, userId, policy.leaveTypeId, year - 1);
  const { carried, forfeited } = computeCarryover(prior.available, policy.carryoverMaxHours);
  if (forfeited > 0.009) {
    await insertLedger(client, {
      userId,
      leaveTypeId: policy.leaveTypeId,
      year: year - 1,
      amountHours: -forfeited,
      reason: "forfeiture",
      note: `Above the ${policy.carryoverMaxHours} hour carryover cap into ${year}`,
      createdBy: actorId,
    });
  }
  if (carried > 0.009) {
    await insertLedger(client, {
      userId,
      leaveTypeId: policy.leaveTypeId,
      year: year - 1,
      amountHours: -carried,
      reason: "carry_out",
      note: `Moved to ${year}`,
      createdBy: actorId,
    });
  }
  await insertLedger(client, {
    userId,
    leaveTypeId: policy.leaveTypeId,
    year,
    amountHours: carried,
    reason: "carryover",
    note: carried > 0 ? `Brought forward from ${year - 1}` : `Opened ${year}`,
    createdBy: actorId,
  });
  return true;
}
