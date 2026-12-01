import path from "path";
import dotenv from "dotenv";

dotenv.config({ path: path.resolve(__dirname, "../../.env") });
dotenv.config({ path: path.resolve(__dirname, "../.env") });

function flag(name: string, fallback = false): boolean {
  const value = process.env[name];
  if (value == null || value === "") return fallback;
  return value === "true" || value === "1";
}

export type EmailProviderName = "console" | "smtp" | "gmail";

export function getConfig() {
  const nodeEnv = process.env.NODE_ENV ?? "development";
  const databaseUrl = process.env.DATABASE_URL ?? "postgres://sti:sti@localhost:5432/sti_pto";
  if (nodeEnv === "test" && !/test/i.test(databaseUrl)) {
    throw new Error("Refusing to run tests against a database URL that does not look like a test database.");
  }
  const emailProvider = (process.env.EMAIL_PROVIDER ?? "console") as EmailProviderName;
  return {
    nodeEnv,
    port: Number(process.env.PORT ?? (nodeEnv === "production" ? 8080 : 4000)),
    databaseUrl,
    sessionSecret: process.env.SESSION_SECRET ?? "dev-only-change-me",
    appBaseUrl: (process.env.APP_BASE_URL ?? "http://localhost:5173").replace(/\/$/, ""),
    hoursPerDay: Number(process.env.HOURS_PER_DAY ?? 8),
    hostedDomain: (process.env.HOSTED_DOMAIN ?? "setxind.com").toLowerCase(),
    devAuthBypass: flag("DEV_AUTH_BYPASS", nodeEnv === "development"),
    autoProvision: flag("AUTO_PROVISION", false),
    seedDemo: flag("SEED_DEMO", false),
    googleClientId: process.env.GOOGLE_CLIENT_ID ?? "",
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
    googleRedirectUri: process.env.GOOGLE_REDIRECT_URI ?? "",
    emailProvider,
    smtpHost: process.env.SMTP_HOST ?? "",
    smtpPort: Number(process.env.SMTP_PORT ?? 587),
    smtpUser: process.env.SMTP_USER ?? "",
    smtpPass: process.env.SMTP_PASS ?? "",
    smtpFrom: process.env.SMTP_FROM ?? "STI Time Off <pto@setxind.com>",
    gmailSender: process.env.GMAIL_SENDER ?? "pto@setxind.com",
    gmailClientId: process.env.GMAIL_CLIENT_ID ?? "",
    gmailClientSecret: process.env.GMAIL_CLIENT_SECRET ?? "",
    gmailRefreshToken: process.env.GMAIL_REFRESH_TOKEN ?? "",
    gmailServiceAccountEmail: process.env.GMAIL_SERVICE_ACCOUNT_EMAIL ?? "",
    gmailServiceAccountPrivateKey: process.env.GMAIL_SERVICE_ACCOUNT_PRIVATE_KEY ?? "",
    gmailImpersonate: process.env.GMAIL_IMPERSONATE ?? "",
    calendarSync: flag("GOOGLE_CALENDAR_SYNC", false),
    calendarServiceAccountEmail: process.env.GOOGLE_CALENDAR_SERVICE_ACCOUNT_EMAIL ?? "",
    calendarPrivateKey: process.env.GOOGLE_CALENDAR_PRIVATE_KEY ?? "",
  };
}

export type AppConfig = ReturnType<typeof getConfig>;
