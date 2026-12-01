import { Router } from "express";
import { getPool } from "../db";
import { todayISO } from "../domain/dates";
import { asyncHandler, requireUser, type AuthedRequest } from "../middleware";
import { balancesForUser } from "../services/balances";
import { listLeaveTypes } from "../services/directory";
import { currentYear, listRequests, pendingCount } from "../services/requests";

export function summaryRouter(): Router {
  const router = Router();
  router.get(
    "/",
    requireUser,
    asyncHandler(async (req, res) => {
      const user = (req as AuthedRequest).user;
      const year = currentYear();
      const today = todayISO();
      const pool = getPool();
      const types = await listLeaveTypes(pool, false);
      const [balances, mine, queue] = await Promise.all([
        balancesForUser(pool, user.id, year, types),
        listRequests(user, { scope: "mine" }),
        pendingCount(user),
      ]);
      const holiday = await pool.query(
        `SELECT name, holiday_date::text AS holiday_date
         FROM holidays
         WHERE holiday_date >= $1 AND (site_id IS NULL OR site_id = $2)
         ORDER BY holiday_date LIMIT 1`,
        [today, user.site?.id ?? null],
      );
      const upcoming = mine
        .filter((request) => (request.status === "approved" || request.status === "pending") && request.endDate >= today)
        .slice(0, 5);
      const recent = [...mine].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, 6);
      res.json({
        year,
        today,
        balances,
        upcoming,
        recent,
        queue,
        nextHoliday: holiday.rows[0]
          ? { name: holiday.rows[0].name, date: String(holiday.rows[0].holiday_date).slice(0, 10) }
          : null,
      });
    }),
  );
  return router;
}
