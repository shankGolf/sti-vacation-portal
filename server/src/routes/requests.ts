import { Router } from "express";
import { z } from "zod";
import { getPool } from "../db";
import { isISODate } from "../domain/dates";
import { badRequest, forbidden, notFound } from "../errors";
import { asyncHandler, parseBody, requireUser, type AuthedRequest } from "../middleware";
import {
  calendarEvents,
  cancelRequest,
  canViewRequest,
  createRequest,
  decideByToken,
  decideRequest,
  decisionPreview,
  getRequest,
  listRequests,
  pendingCount,
  previewRequest,
} from "../services/requests";

const day = z.string().refine(isISODate, "Use a real date.");
const portion = z.enum(["full", "half_am", "half_pm"]);

const requestBody = z.object({
  leaveTypeId: z.string().uuid(),
  startDate: day,
  endDate: day,
  portion,
  hours: z.number().positive().max(500).nullable().optional(),
  note: z.string().max(2000).nullable().optional(),
});

export function requestRouter(): Router {
  const router = Router();

  router.get(
    "/calendar",
    requireUser,
    asyncHandler(async (req, res) => {
      const from = String(req.query.from || "");
      const to = String(req.query.to || "");
      if (!isISODate(from) || !isISODate(to)) throw badRequest("Pick a start and end date.");
      const events = await calendarEvents({
        from,
        to,
        siteId: optionalUuid(req.query.siteId),
        departmentId: optionalUuid(req.query.departmentId),
        status: typeof req.query.status === "string" ? req.query.status : undefined,
      });
      res.json({ events });
    }),
  );

  router.get(
    "/queue/count",
    requireUser,
    asyncHandler(async (req, res) => {
      const count = await pendingCount((req as AuthedRequest).user);
      res.json({ count });
    }),
  );

  router.post(
    "/preview",
    requireUser,
    asyncHandler(async (req, res) => {
      const body = parseBody(requestBody, req.body);
      const preview = await previewRequest((req as AuthedRequest).user, {
        ...body,
        hoursOverride: body.hours ?? null,
      });
      res.json(preview);
    }),
  );

  router.get(
    "/",
    requireUser,
    asyncHandler(async (req, res) => {
      const scope = req.query.scope === "team" || req.query.scope === "company" ? req.query.scope : "mine";
      let status = typeof req.query.status === "string" ? req.query.status : undefined;
      if (scope === "team" && !status) status = "pending";
      const requests = await listRequests((req as AuthedRequest).user, {
        scope,
        status,
        from: typeof req.query.from === "string" && isISODate(req.query.from) ? req.query.from : undefined,
        to: typeof req.query.to === "string" && isISODate(req.query.to) ? req.query.to : undefined,
      });
      res.json({ requests });
    }),
  );

  router.post(
    "/",
    requireUser,
    asyncHandler(async (req, res) => {
      const body = parseBody(requestBody, req.body);
      const result = await createRequest((req as AuthedRequest).user, {
        ...body,
        hoursOverride: body.hours ?? null,
        note: body.note,
      });
      res.status(201).json(result);
    }),
  );

  router.get(
    "/decisions/:token",
    asyncHandler(async (req, res) => {
      const preview = await decisionPreview(req.params.token);
      res.json(preview);
    }),
  );

  router.post(
    "/decisions/:token",
    asyncHandler(async (req, res) => {
      const body = parseBody(
        z.object({
          decision: z.enum(["approve", "deny"]),
          note: z.string().max(2000).nullable().optional(),
        }),
        req.body,
      );
      const request = await decideByToken(req.params.token, body.decision, body.note);
      res.json({ request });
    }),
  );

  router.get(
    "/:id",
    requireUser,
    asyncHandler(async (req, res) => {
      const request = await getRequestByActor(req);
      res.json({ request });
    }),
  );

  router.post(
    "/:id/cancel",
    requireUser,
    asyncHandler(async (req, res) => {
      const request = await cancelRequest((req as AuthedRequest).user, req.params.id);
      res.json({ request });
    }),
  );

  router.post(
    "/:id/decide",
    requireUser,
    asyncHandler(async (req, res) => {
      const body = parseBody(
        z.object({
          decision: z.enum(["approve", "deny"]),
          note: z.string().max(2000).nullable().optional(),
        }),
        req.body,
      );
      const request = await decideRequest((req as AuthedRequest).user, req.params.id, body.decision, body.note);
      res.json({ request });
    }),
  );

  return router;
}

async function getRequestByActor(req: import("express").Request) {
  const request = await getRequest(getPool(), req.params.id);
  if (!request) throw notFound("Request not found.");
  if (!canViewRequest((req as AuthedRequest).user, request)) throw forbidden("You cannot view this request.");
  return request;
}

function optionalUuid(value: unknown): string | undefined {
  if (typeof value !== "string" || value === "" || value === "all") return undefined;
  if (!/^[0-9a-f-]{36}$/i.test(value)) throw badRequest("That filter is not valid.");
  return value;
}
