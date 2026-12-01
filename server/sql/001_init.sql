CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('site', 'jobsite')),
  city TEXT,
  address TEXT,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  google_sub TEXT UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('employee', 'manager', 'hr_admin')),
  site_id UUID REFERENCES sites(id),
  department_id UUID REFERENCES departments(id),
  manager_id UUID REFERENCES users(id),
  employee_number TEXT,
  phone TEXT,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS users_manager_idx ON users (manager_id);
CREATE INDEX IF NOT EXISTS users_site_idx ON users (site_id);
CREATE INDEX IF NOT EXISTS users_department_idx ON users (department_id);

CREATE TABLE IF NOT EXISTS leave_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  paid BOOLEAN NOT NULL DEFAULT true,
  requires_balance BOOLEAN NOT NULL DEFAULT true,
  color TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  sort_order INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS accrual_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  leave_type_id UUID NOT NULL REFERENCES leave_types(id),
  name TEXT NOT NULL,
  cadence TEXT NOT NULL CHECK (cadence IN ('annual', 'monthly', 'semimonthly', 'biweekly')),
  hours_per_grant NUMERIC(8,2) NOT NULL CHECK (hours_per_grant >= 0),
  cap_hours NUMERIC(8,2),
  carryover_max_hours NUMERIC(8,2),
  grant_month INT,
  grant_day INT,
  anchor_date DATE,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS accrual_policies_type_idx ON accrual_policies (leave_type_id);

CREATE TABLE IF NOT EXISTS holidays (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  holiday_date DATE NOT NULL,
  site_id UUID REFERENCES sites(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS holidays_company_uniq
  ON holidays (holiday_date, name)
  WHERE site_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS holidays_site_uniq
  ON holidays (holiday_date, name, site_id)
  WHERE site_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS time_off_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  leave_type_id UUID NOT NULL REFERENCES leave_types(id),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  portion TEXT NOT NULL CHECK (portion IN ('full', 'half_am', 'half_pm')),
  hours NUMERIC(8,2) NOT NULL CHECK (hours > 0),
  business_days INT NOT NULL CHECK (business_days >= 0),
  note TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'denied', 'cancelled')),
  decided_by UUID REFERENCES users(id),
  decided_at TIMESTAMPTZ,
  decision_note TEXT,
  calendar_event_id TEXT,
  calendar_sync_status TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);

CREATE INDEX IF NOT EXISTS requests_user_status_idx ON time_off_requests (user_id, status);
CREATE INDEX IF NOT EXISTS requests_dates_idx ON time_off_requests (start_date, end_date);
CREATE INDEX IF NOT EXISTS requests_status_idx ON time_off_requests (status);

CREATE TABLE IF NOT EXISTS approval_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES time_off_requests(id) ON DELETE CASCADE,
  manager_id UUID NOT NULL REFERENCES users(id),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS balance_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  leave_type_id UUID NOT NULL REFERENCES leave_types(id),
  year INT NOT NULL,
  amount_hours NUMERIC(8,2) NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN (
    'carryover',
    'carry_out',
    'accrual',
    'usage',
    'pending_hold',
    'pending_release',
    'adjustment',
    'import',
    'forfeiture'
  )),
  request_id UUID REFERENCES time_off_requests(id),
  note TEXT,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ledger_user_type_year_idx
  ON balance_ledger (user_id, leave_type_id, year);

CREATE TABLE IF NOT EXISTS audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES users(id),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_log_created_idx ON audit_log (created_at DESC);

CREATE TABLE IF NOT EXISTS email_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body_text TEXT NOT NULL,
  body_html TEXT,
  provider TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
