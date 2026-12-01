import { createHmac, timingSafeEqual } from "crypto";
import type { Request, Response } from "express";
import { getConfig } from "../config";

export type SessionPayload = {
  uid: string;
  email: string;
  role: string;
  exp: number;
};

const COOKIE = "sti_session";

function sign(body: string): string {
  return createHmac("sha256", getConfig().sessionSecret).update(body).digest("base64url");
}

export function createSessionToken(input: { uid: string; email: string; role: string }): string {
  const payload: SessionPayload = {
    uid: input.uid,
    email: input.email,
    role: input.role,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 12,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function readSessionToken(token: string | undefined): SessionPayload | null {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = sign(body);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString()) as SessionPayload;
    if (!payload.uid || !payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export function setSessionCookie(res: Response, token: string): void {
  const config = getConfig();
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: config.nodeEnv === "production",
    path: "/",
    maxAge: 1000 * 60 * 60 * 24 * 12,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(COOKIE, { path: "/" });
}

export function sessionFromRequest(req: Request): SessionPayload | null {
  const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
  return readSessionToken(cookies?.[COOKIE]);
}

export { COOKIE as SESSION_COOKIE };
