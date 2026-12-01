import path from "path";
import fs from "fs";
import cookieParser from "cookie-parser";
import express from "express";
import { getConfig } from "./config";
import { getPool } from "./db";
import { attachUser, errorHandler } from "./middleware";
import { adminRouter, balanceRouter, directoryRouter } from "./routes/admin";
import { authRouter } from "./routes/auth";
import { requestRouter } from "./routes/requests";
import { summaryRouter } from "./routes/summary";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("X-Robots-Tag", "noindex");
    next();
  });
  app.use(express.json({ limit: "2mb" }));
  app.use(cookieParser());
  app.use(attachUser);

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "sti-time-off" });
  });

  app.get("/api/dev/emails", async (req, res, next) => {
    try {
      if (!getConfig().devAuthBypass) {
        res.status(404).json({ error: "Not found." });
        return;
      }
      const user = (req as express.Request & { user?: { role: string } }).user;
      if (!user) {
        res.status(401).json({ error: "Sign in required." });
        return;
      }
      const result = await getPool().query(
        `SELECT id, to_email, subject, body_text, provider, created_at
         FROM email_log ORDER BY created_at DESC LIMIT 40`,
      );
      res.json({
        emails: result.rows.map((row) => ({
          id: row.id,
          to: row.to_email,
          subject: row.subject,
          text: row.body_text,
          provider: row.provider,
          createdAt: new Date(row.created_at as string).toISOString(),
        })),
      });
    } catch (error) {
      next(error);
    }
  });

  app.use("/api/auth", authRouter());
  app.use("/api/summary", summaryRouter());
  app.use("/api/directory", directoryRouter());
  app.use("/api/balances", balanceRouter());
  app.use("/api/requests", requestRouter());
  app.use("/api/admin", adminRouter());

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found." });
  });

  const clientDist = path.resolve(__dirname, "../../client/dist");
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api")) {
        next();
        return;
      }
      res.sendFile(path.join(clientDist, "index.html"));
    });
  }

  app.use(errorHandler);
  return app;
}
