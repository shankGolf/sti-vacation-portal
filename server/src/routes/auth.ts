import { randomBytes } from "crypto";
import { Router } from "express";
import { z } from "zod";
import { googleAuthUrl, googleConfigured, profileFromCode, upsertGoogleUser } from "../auth/google";
import { clearSessionCookie, createSessionToken, setSessionCookie } from "../auth/session";
import { getConfig } from "../config";
import { getPool } from "../db";
import { forbidden } from "../errors";
import { asyncHandler, parseBody, type AuthedRequest } from "../middleware";
import { getUserByEmail, listUsers } from "../services/directory";

export function authRouter(): Router {
  const router = Router();

  router.get(
    "/me",
    asyncHandler(async (req, res) => {
      const config = getConfig();
      const user = (req as AuthedRequest).user ?? null;
      res.json({
        user,
        devAuth: config.devAuthBypass,
        googleEnabled: googleConfigured(),
        hostedDomain: config.hostedDomain,
        calendarSync: config.calendarSync,
      });
    }),
  );

  router.post(
    "/logout",
    asyncHandler(async (_req, res) => {
      clearSessionCookie(res);
      res.json({ ok: true });
    }),
  );

  router.get(
    "/google",
    asyncHandler(async (_req, res) => {
      if (!googleConfigured()) throw forbidden("Google sign-in is not configured.");
      const state = randomBytes(16).toString("hex");
      res.cookie("oauth_state", state, {
        httpOnly: true,
        sameSite: "lax",
        secure: getConfig().nodeEnv === "production",
        maxAge: 10 * 60 * 1000,
        path: "/",
      });
      res.redirect(googleAuthUrl(state));
    }),
  );

  router.get(
    "/google/callback",
    asyncHandler(async (req, res) => {
      const config = getConfig();
      const state = typeof req.query.state === "string" ? req.query.state : "";
      const cookieState = (req.cookies?.oauth_state as string | undefined) ?? "";
      res.clearCookie("oauth_state", { path: "/" });
      if (!state || state !== cookieState) {
        res.redirect(`${config.appBaseUrl}/login?error=state`);
        return;
      }
      if (typeof req.query.error === "string") {
        res.redirect(`${config.appBaseUrl}/login?error=denied`);
        return;
      }
      const code = typeof req.query.code === "string" ? req.query.code : "";
      try {
        const profile = await profileFromCode(code);
        const user = await upsertGoogleUser(profile);
        setSessionCookie(res, createSessionToken({ uid: user.id, email: user.email, role: user.role }));
        res.redirect(config.appBaseUrl);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Sign-in failed";
        res.redirect(`${config.appBaseUrl}/login?error=${encodeURIComponent(message)}`);
      }
    }),
  );

  router.get(
    "/dev/users",
    asyncHandler(async (_req, res) => {
      if (!getConfig().devAuthBypass) throw forbidden("Demo sign-in is turned off.");
      const users = await listUsers(getPool());
      res.json({
        users: users
          .filter((user) => user.active)
          .map((user) => ({
            email: user.email,
            name: user.name,
            role: user.role,
            site: user.site?.name ?? null,
            department: user.department?.name ?? null,
          })),
      });
    }),
  );

  router.post(
    "/dev/login",
    asyncHandler(async (req, res) => {
      if (!getConfig().devAuthBypass) throw forbidden("Demo sign-in is turned off.");
      const body = parseBody(z.object({ email: z.string().email() }), req.body);
      const user = await getUserByEmail(getPool(), body.email.toLowerCase());
      if (!user || !user.active) throw forbidden("That demo account is not available.");
      setSessionCookie(res, createSessionToken({ uid: user.id, email: user.email, role: user.role }));
      res.json({ user });
    }),
  );

  return router;
}
