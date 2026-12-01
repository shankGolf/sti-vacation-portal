import type { NextFunction, Request, Response } from "express";
import { ZodError, type ZodType } from "zod";
import { getPool } from "./db";
import { ApiError, badRequest, forbidden, unauthorized } from "./errors";
import { sessionFromRequest } from "./auth/session";
import { getUserById, type UserDto } from "./services/directory";

export type AuthedRequest = Request & { user: UserDto };

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export async function attachUser(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const session = sessionFromRequest(req);
    if (!session) {
      next();
      return;
    }
    const user = await getUserById(getPool(), session.uid);
    if (user?.active) (req as AuthedRequest).user = user;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireUser(req: Request, _res: Response, next: NextFunction): void {
  if (!(req as AuthedRequest).user) {
    next(unauthorized());
    return;
  }
  next();
}

export function requireHr(req: Request, _res: Response, next: NextFunction): void {
  const user = (req as AuthedRequest).user;
  if (!user) {
    next(unauthorized());
    return;
  }
  if (user.role !== "hr_admin") {
    next(forbidden("HR access is required."));
    return;
  }
  next();
}

export function parseBody<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw badRequest(issue?.message || "Check the form and try again.");
  }
  return result.data;
}

export function errorHandler(error: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (error instanceof ApiError) {
    res.status(error.status).json({ error: error.message, details: error.details });
    return;
  }
  if (error instanceof ZodError) {
    res.status(400).json({ error: error.issues[0]?.message || "Check the form and try again." });
    return;
  }
  console.error(error);
  res.status(500).json({ error: "Something went wrong." });
}
