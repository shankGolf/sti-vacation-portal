import { createRemoteJWKSet, jwtVerify } from "jose";
import { getConfig } from "../config";
import { getPool } from "../db";
import { forbidden } from "../errors";
import { audit } from "../services/audit";
import { getUserByEmail, type UserDto } from "../services/directory";

const JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

export function googleConfigured(): boolean {
  const config = getConfig();
  return Boolean(config.googleClientId && config.googleClientSecret && config.googleRedirectUri);
}

export function googleAuthUrl(state: string): string {
  const config = getConfig();
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", config.googleClientId);
  url.searchParams.set("redirect_uri", config.googleRedirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("hd", config.hostedDomain);
  url.searchParams.set("prompt", "select_account");
  url.searchParams.set("state", state);
  return url.toString();
}

export async function profileFromCode(code: string): Promise<{
  sub: string;
  email: string;
  name: string;
  hd?: string;
}> {
  const config = getConfig();
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.googleClientId,
      client_secret: config.googleClientSecret,
      redirect_uri: config.googleRedirectUri,
      grant_type: "authorization_code",
    }),
  });
  const data = (await response.json()) as { id_token?: string; error?: string; error_description?: string };
  if (!response.ok || !data.id_token) {
    throw forbidden(data.error_description || "Google sign-in was rejected.");
  }
  const { payload } = await jwtVerify(data.id_token, JWKS, {
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    audience: config.googleClientId,
  });
  const email = String(payload.email || "").toLowerCase();
  const hd = payload.hd ? String(payload.hd).toLowerCase() : undefined;
  const domain = config.hostedDomain;
  const emailDomain = email.split("@")[1];
  if (!email || payload.email_verified !== true) {
    throw forbidden("Google did not confirm this email address.");
  }
  if (hd !== domain && emailDomain !== domain) {
    throw forbidden(`Sign in with your @${domain} account.`);
  }
  return {
    sub: String(payload.sub),
    email,
    name: String(payload.name || email),
    hd,
  };
}

export async function upsertGoogleUser(profile: { sub: string; email: string; name: string }): Promise<UserDto> {
  const pool = getPool();
  const existing = await getUserByEmail(pool, profile.email);
  if (existing) {
    if (!existing.active) throw forbidden("This account is inactive. Contact HR.");
    await pool.query(`UPDATE users SET google_sub = $2, updated_at = now() WHERE id = $1 AND google_sub IS NULL`, [
      existing.id,
      profile.sub,
    ]);
    await audit(pool, {
      actorId: existing.id,
      action: "auth.google",
      entityType: "user",
      entityId: existing.id,
    });
    return (await getUserByEmail(pool, profile.email)) || existing;
  }
  const count = await pool.query(`SELECT count(*)::int AS n FROM users`);
  const firstUser = Number(count.rows[0].n) === 0;
  if (!firstUser && !getConfig().autoProvision) {
    throw forbidden("HR has not added this account yet. Ask them to import you, then sign in again.");
  }
  const inserted = await pool.query(
    `INSERT INTO users (email, name, google_sub, role) VALUES ($1, $2, $3, $4) RETURNING id`,
    [profile.email, profile.name, profile.sub, firstUser ? "hr_admin" : "employee"],
  );
  await audit(pool, {
    actorId: String(inserted.rows[0].id),
    action: "auth.provision",
    entityType: "user",
    entityId: String(inserted.rows[0].id),
  });
  const created = await getUserByEmail(pool, profile.email);
  if (!created) throw forbidden("Could not create the account.");
  return created;
}
