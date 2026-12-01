export type Role = "employee" | "manager" | "hr_admin";
export type Portion = "full" | "half_am" | "half_pm";
export type RequestStatus = "pending" | "approved" | "denied" | "cancelled";

export type User = {
  id: string;
  email: string;
  name: string;
  role: Role;
  employeeNumber: string | null;
  phone: string | null;
  active: boolean;
  googleLinked: boolean;
  site: { id: string; name: string; code: string; kind: string } | null;
  department: { id: string; name: string; code: string } | null;
  manager: { id: string; name: string; email: string } | null;
};

export type LeaveType = {
  id: string;
  code: string;
  name: string;
  paid: boolean;
  requiresBalance: boolean;
  color: string;
  active: boolean;
  sortOrder: number;
};

export type Site = {
  id: string;
  name: string;
  code: string;
  kind: "site" | "jobsite";
  city: string | null;
  address?: string | null;
  active: boolean;
};

export type Department = {
  id: string;
  name: string;
  code: string;
  active: boolean;
};

export type Holiday = {
  id: string;
  name: string;
  date: string;
  siteId: string | null;
  siteName: string | null;
};

export type Policy = {
  id: string;
  leaveTypeId: string;
  name: string;
  cadence: "annual" | "monthly" | "semimonthly" | "biweekly";
  hoursPerGrant: number;
  capHours: number | null;
  carryoverMaxHours: number | null;
  grantMonth: number | null;
  grantDay: number | null;
  anchorDate: string | null;
  active: boolean;
};

export type TimeRequest = {
  id: string;
  status: RequestStatus;
  startDate: string;
  endDate: string;
  portion: Portion;
  hours: number;
  businessDays: number;
  note: string | null;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
  calendarSyncStatus: string | null;
  leaveType: {
    id: string;
    code: string;
    name: string;
    color: string;
    paid: boolean;
    requiresBalance: boolean;
  };
  employee: {
    id: string;
    name: string;
    email: string;
    employeeNumber: string | null;
    siteId: string | null;
    siteName: string | null;
    departmentId: string | null;
    departmentName: string | null;
    managerId: string | null;
    managerName: string | null;
  };
  decidedByName: string | null;
};

export type Balance = {
  leaveTypeId: string;
  year: number;
  accrued: number;
  carried: number;
  carriedOut: number;
  adjustments: number;
  used: number;
  pending: number;
  forfeited: number;
  bank: number;
  available: number;
  leaveType: LeaveType;
};

export type LedgerEntry = {
  id: string;
  year: number;
  amountHours: number;
  reason: string;
  note: string | null;
  requestId: string | null;
  createdBy: string | null;
  createdAt: string;
  leaveTypeId: string;
};

export type Preview = {
  hours: number;
  businessDays: number;
  dates: string[];
  holidayDates: string[];
  portion: Portion;
  portionLabel: string;
  warnings: string[];
  errors: string[];
  balances: Array<{ year: number; available: number; hours: number; remaining: number }>;
  approverNames: string[];
};

export type CalendarEvent = {
  id: string;
  userId: string;
  userName: string;
  leaveType: string;
  leaveCode: string;
  color: string;
  startDate: string;
  endDate: string;
  portion: Portion;
  hours: number;
  status: string;
  siteId: string | null;
  siteName: string | null;
  departmentId: string | null;
  departmentName: string | null;
};

export type AuthState = {
  user: User | null;
  devAuth: boolean;
  googleEnabled: boolean;
  hostedDomain: string;
  calendarSync: boolean;
};
