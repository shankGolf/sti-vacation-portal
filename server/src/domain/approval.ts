export type Role = "employee" | "manager" | "hr_admin";
export type RequestStatus = "pending" | "approved" | "denied" | "cancelled";
export type Decision = "approve" | "deny";

export type Actor = {
  id: string;
  role: Role;
  active: boolean;
};

export type RequestSnapshot = {
  id: string;
  userId: string;
  status: RequestStatus;
  managerId: string | null;
};

export function decisionStatus(decision: Decision): Exclude<RequestStatus, "pending" | "cancelled"> {
  return decision === "approve" ? "approved" : "denied";
}

export function assertCanCancel(actor: Actor, request: RequestSnapshot): string | null {
  if (!actor.active) return "This account is inactive.";
  if (request.userId !== actor.id) return "You can only cancel your own request.";
  if (request.status !== "pending") return "Only a pending request can be cancelled.";
  return null;
}

export function assertCanDecide(actor: Actor, request: RequestSnapshot): string | null {
  if (!actor.active) return "This account is inactive.";
  if (request.status !== "pending") return "This request has already been decided.";
  if (request.userId === actor.id) return "You cannot approve or deny your own request.";
  if (actor.role === "hr_admin") return null;
  if (actor.role === "manager" && request.managerId === actor.id) return null;
  return "You are not the approver for this request.";
}

export function isOpenStatus(status: RequestStatus): boolean {
  return status === "pending" || status === "approved";
}
