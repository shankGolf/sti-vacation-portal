import nodemailer from "nodemailer";
import { getConfig } from "../config";
import { getPool } from "../db";
import { refreshTokenAccessToken, serviceAccountAccessToken } from "../google/serviceAccount";

export type OutboundEmail = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

export interface EmailProvider {
  readonly name: string;
  send(message: OutboundEmail): Promise<void>;
}

async function logEmail(message: OutboundEmail, provider: string): Promise<void> {
  await getPool().query(
    `INSERT INTO email_log (to_email, subject, body_text, body_html, provider)
     VALUES ($1, $2, $3, $4, $5)`,
    [message.to, message.subject, message.text, message.html, provider],
  );
}

export class ConsoleEmailProvider implements EmailProvider {
  readonly name = "console";

  async send(message: OutboundEmail): Promise<void> {
    console.log(`\n----- email to ${message.to} -----\n${message.subject}\n${message.text}\n----- end email -----\n`);
    await logEmail(message, this.name);
  }
}

export class SmtpEmailProvider implements EmailProvider {
  readonly name = "smtp";

  async send(message: OutboundEmail): Promise<void> {
    const config = getConfig();
    if (!config.smtpHost) throw new Error("SMTP_HOST is not set");
    const transport = nodemailer.createTransport({
      host: config.smtpHost,
      port: config.smtpPort,
      secure: config.smtpPort === 465,
      auth: config.smtpUser ? { user: config.smtpUser, pass: config.smtpPass } : undefined,
    });
    await transport.sendMail({
      from: config.smtpFrom,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
    await logEmail(message, this.name);
  }
}

export class GmailEmailProvider implements EmailProvider {
  readonly name = "gmail";

  async send(message: OutboundEmail): Promise<void> {
    const config = getConfig();
    const accessToken = await gmailAccessToken();
    const from = config.gmailSender;
    const raw = Buffer.from(
      [
        `From: ${from}`,
        `To: ${message.to}`,
        `Subject: ${message.subject}`,
        "MIME-Version: 1.0",
        "Content-Type: text/html; charset=utf-8",
        "",
        message.html,
      ].join("\r\n"),
    ).toString("base64url");
    const user = config.gmailImpersonate || "me";
    const response = await fetch(`https://gmail.googleapis.com/gmail/v1/users/${encodeURIComponent(user)}/messages/send`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ raw }),
    });
    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`Gmail send failed (${response.status}): ${detail.slice(0, 400)}`);
    }
    await logEmail(message, this.name);
  }
}

async function gmailAccessToken(): Promise<string> {
  const config = getConfig();
  if (config.gmailServiceAccountEmail && config.gmailServiceAccountPrivateKey) {
    return serviceAccountAccessToken({
      clientEmail: config.gmailServiceAccountEmail,
      privateKey: config.gmailServiceAccountPrivateKey,
      scope: "https://www.googleapis.com/auth/gmail.send",
      subject: config.gmailImpersonate || config.gmailSender,
    });
  }
  if (config.gmailClientId && config.gmailClientSecret && config.gmailRefreshToken) {
    return refreshTokenAccessToken({
      clientId: config.gmailClientId,
      clientSecret: config.gmailClientSecret,
      refreshToken: config.gmailRefreshToken,
    });
  }
  throw new Error("Gmail provider needs a service account or an OAuth refresh token. See README.");
}

export function createEmailProvider(): EmailProvider {
  const name = getConfig().emailProvider;
  if (name === "smtp") return new SmtpEmailProvider();
  if (name === "gmail") return new GmailEmailProvider();
  return new ConsoleEmailProvider();
}

export async function sendEmail(message: OutboundEmail): Promise<void> {
  const provider = createEmailProvider();
  await provider.send(message);
}
