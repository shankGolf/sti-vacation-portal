import { getConfig } from "../config";
import { formatRange } from "../domain/dates";
import { portionLabel, type Portion } from "../domain/hours";
import type { OutboundEmail } from "./provider";

export function approvalEmail(input: {
  to: string;
  managerName: string;
  employeeName: string;
  leaveType: string;
  startDate: string;
  endDate: string;
  portion: Portion;
  hours: number;
  note: string | null;
  token: string;
}): OutboundEmail {
  const link = `${getConfig().appBaseUrl}/decide/${input.token}`;
  const when = formatRange(input.startDate, input.endDate);
  const note = input.note?.trim() ? input.note.trim() : "No note.";
  const subject = `Time off request: ${input.employeeName} · ${input.leaveType}`;
  const text = [
    `${input.managerName},`,
    "",
    `${input.employeeName} requested ${input.leaveType.toLowerCase()} time.`,
    "",
    when,
    portionLabel(input.portion),
    `${input.hours} hours`,
    `Note: ${note}`,
    "",
    "Open the request to approve or deny it. The link is private and works once a decision is saved.",
    link,
    "",
    "You can also use the approval queue in STI Time Off.",
    "",
    "STI Group · SETX Industries",
  ].join("\n");
  const html = `
    <div style="font-family: Georgia, serif; color: #122433; max-width: 560px;">
      <p style="font-family: sans-serif; letter-spacing: 0.14em; text-transform: uppercase; font-size: 12px; color: #8a5a0b;">STI Time Off</p>
      <h1 style="font-size: 24px; font-weight: 600; margin: 0 0 12px;">${escapeHtml(input.employeeName)} requested time off</h1>
      <p style="font-family: sans-serif; font-size: 16px; line-height: 1.5;">${escapeHtml(input.leaveType)} · ${escapeHtml(when)}<br/>${escapeHtml(portionLabel(input.portion))} · ${input.hours} hours</p>
      <p style="font-family: sans-serif; font-size: 15px; line-height: 1.5; background: #f4f7f8; padding: 12px 14px; border-radius: 8px;">${escapeHtml(note)}</p>
      <p style="font-family: sans-serif;"><a href="${link}" style="display: inline-block; background: #0f2740; color: white; text-decoration: none; padding: 12px 18px; border-radius: 8px;">Review request</a></p>
      <p style="font-family: sans-serif; font-size: 13px; color: #5d7182;">The link opens a page where you approve or deny. Mail programs sometimes prefetch links, so this message never decides the request by itself.</p>
    </div>`;
  return { to: input.to, subject, text, html };
}

export function decisionEmail(input: {
  to: string;
  employeeName: string;
  leaveType: string;
  startDate: string;
  endDate: string;
  hours: number;
  status: "approved" | "denied";
  decisionNote: string | null;
  approverName: string;
}): OutboundEmail {
  const when = formatRange(input.startDate, input.endDate);
  const approved = input.status === "approved";
  const subject = approved
    ? `Approved: ${input.leaveType} ${when}`
    : `Not approved: ${input.leaveType} ${when}`;
  const note = input.decisionNote?.trim() ? input.decisionNote.trim() : "";
  const text = [
    `${input.employeeName},`,
    "",
    approved
      ? `${input.approverName} approved your ${input.leaveType.toLowerCase()} request.`
      : `${input.approverName} did not approve your ${input.leaveType.toLowerCase()} request.`,
    when,
    `${input.hours} hours`,
    note ? `Note: ${note}` : "",
    "",
    `${getConfig().appBaseUrl}/requests`,
  ]
    .filter(Boolean)
    .join("\n");
  const html = `
    <div style="font-family: sans-serif; color: #122433; max-width: 560px;">
      <p style="letter-spacing: 0.14em; text-transform: uppercase; font-size: 12px; color: #8a5a0b;">STI Time Off</p>
      <h1 style="font-family: Georgia, serif; font-size: 24px;">${approved ? "Approved" : "Not approved"}</h1>
      <p>${escapeHtml(input.leaveType)} · ${escapeHtml(when)} · ${input.hours} hours</p>
      ${note ? `<p>${escapeHtml(note)}</p>` : ""}
      <p style="color: #5d7182; font-size: 13px;">Decided by ${escapeHtml(input.approverName)}.</p>
    </div>`;
  return { to: input.to, subject, text, html };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
