import { importPKCS8, SignJWT } from "jose";

export function normalizePrivateKey(value: string): string {
  return value.replace(/\\n/g, "\n");
}

export async function serviceAccountAccessToken(input: {
  clientEmail: string;
  privateKey: string;
  scope: string;
  subject?: string;
}): Promise<string> {
  const key = await importPKCS8(normalizePrivateKey(input.privateKey), "RS256");
  const now = Math.floor(Date.now() / 1000);
  const jwt = await new SignJWT({ scope: input.scope })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(input.clientEmail)
    .setSubject(input.subject || input.clientEmail)
    .setAudience("https://oauth2.googleapis.com/token")
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });
  const data = (await response.json()) as { access_token?: string; error?: string; error_description?: string };
  if (!response.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || "Google token exchange failed");
  }
  return data.access_token;
}

export async function refreshTokenAccessToken(input: {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}): Promise<string> {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: input.clientId,
      client_secret: input.clientSecret,
      refresh_token: input.refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const data = (await response.json()) as { access_token?: string; error?: string; error_description?: string };
  if (!response.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || "Google refresh failed");
  }
  return data.access_token;
}
