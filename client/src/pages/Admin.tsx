import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { useDirectory } from "../directory";
import { formatLong, formatWhen, hoursLabel, reasonLabel, roleLabel, signedHours } from "../format";
import type { Balance, Department, Holiday, LedgerEntry, Policy, Site, User } from "../types";

const TABS = [
  ["people", "People"],
  ["sites", "Sites"],
  ["departments", "Departments"],
  ["policies", "Policies"],
  ["holidays", "Holidays"],
  ["balances", "Balances"],
  ["data", "Import & payroll"],
  ["audit", "Audit"],
] as const;

type Tab = (typeof TABS)[number][0];

export function AdminPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as Tab) || "balances";
  useEffect(() => {
    document.title = "Admin · STI Time Off";
  }, []);
  if (user && user.role !== "hr_admin") return <div className="banner info">Admin tools are limited to HR.</div>;

  return (
    <div>
      <div className="page-head">
        <div>
          <p className="kicker">HR</p>
          <h1>Admin</h1>
        </div>
      </div>
      <div className="tabs" role="tablist">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setParams({ tab: id })}>
            {label}
          </button>
        ))}
      </div>
      {tab === "people" && <PeopleTab />}
      {tab === "sites" && <SitesTab />}
      {tab === "departments" && <DepartmentsTab />}
      {tab === "policies" && <PoliciesTab />}
      {tab === "holidays" && <HolidaysTab />}
      {tab === "balances" && <BalancesTab />}
      {tab === "data" && <DataTab />}
      {tab === "audit" && <AuditTab />}
    </div>
  );
}

function PeopleTab() {
  const directory = useDirectory();
  const [users, setUsers] = useState<User[]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<User | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const result = await api<{ users: User[] }>("/api/admin/users");
    setUsers(result.users);
  }
  useEffect(() => {
    load().catch((err) => setError(err instanceof Error ? err.message : "Could not load people."));
  }, []);

  const shown = users.filter((person) => {
    const hay = `${person.name} ${person.email} ${person.employeeNumber ?? ""}`.toLowerCase();
    return hay.includes(query.toLowerCase());
  });

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!selected) return;
    setError(null);
    try {
      const result = await api<{ user: User }>(`/api/admin/users/${selected.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: selected.name,
          role: selected.role,
          siteId: selected.site?.id ?? null,
          departmentId: selected.department?.id ?? null,
          managerId: selected.manager?.id ?? null,
          employeeNumber: selected.employeeNumber,
          phone: selected.phone,
          active: selected.active,
        }),
      });
      setSelected(result.user);
      setMessage(`Saved ${result.user.name}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    }
  }

  return (
    <div className="split">
      <div className="stack">
        <input placeholder="Search name, email, employee number" value={query} onChange={(event) => setQuery(event.target.value)} />
        <div className="card" style={{ padding: 0, maxHeight: 560, overflow: "auto" }}>
          {shown.map((person) => (
            <button
              key={person.id}
              type="button"
              onClick={() => setSelected(person)}
              style={{
                display: "block",
                width: "100%",
                textAlign: "left",
                background: selected?.id === person.id ? "#f3f7fb" : "transparent",
                border: 0,
                borderBottom: "1px solid var(--line)",
                padding: "10px 12px",
              }}
            >
              <strong>{person.name}</strong>
              <div className="muted">
                {roleLabel(person.role)} · {person.site?.code ?? "—"}
                {!person.active ? " · inactive" : ""}
              </div>
            </button>
          ))}
        </div>
      </div>
      <form className="card stack" onSubmit={save}>
        {!selected && <p className="muted">Select a person to change their role, site, department, or manager.</p>}
        {selected && (
          <>
            <h2>{selected.email}</h2>
            {message && <div className="banner good">{message}</div>}
            {error && <div className="banner bad">{error}</div>}
            <label className="field">
              Name
              <input value={selected.name} onChange={(event) => setSelected({ ...selected, name: event.target.value })} />
            </label>
            <label className="field">
              Role
              <select value={selected.role} onChange={(event) => setSelected({ ...selected, role: event.target.value as User["role"] })}>
                <option value="employee">Employee</option>
                <option value="manager">Manager</option>
                <option value="hr_admin">HR admin</option>
              </select>
            </label>
            <label className="field">
              Site
              <select
                value={selected.site?.id ?? ""}
                onChange={(event) => {
                  const site = directory.sites.find((item) => item.id === event.target.value) ?? null;
                  setSelected({ ...selected, site });
                }}
              >
                <option value="">None</option>
                {directory.sites.map((site) => (
                  <option key={site.id} value={site.id}>
                    {site.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Department
              <select
                value={selected.department?.id ?? ""}
                onChange={(event) => {
                  const department = directory.departments.find((item) => item.id === event.target.value) ?? null;
                  setSelected({ ...selected, department });
                }}
              >
                <option value="">None</option>
                {directory.departments.map((department) => (
                  <option key={department.id} value={department.id}>
                    {department.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Manager
              <select
                value={selected.manager?.id ?? ""}
                onChange={(event) => {
                  const manager = users.find((item) => item.id === event.target.value);
                  setSelected({
                    ...selected,
                    manager: manager ? { id: manager.id, name: manager.name, email: manager.email } : null,
                  });
                }}
              >
                <option value="">None — HR approves</option>
                {users
                  .filter((person) => person.id !== selected.id)
                  .map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="field">
              Employee number
              <input
                value={selected.employeeNumber ?? ""}
                onChange={(event) => setSelected({ ...selected, employeeNumber: event.target.value })}
              />
            </label>
            <label className="field">
              Phone
              <input value={selected.phone ?? ""} onChange={(event) => setSelected({ ...selected, phone: event.target.value })} />
            </label>
            <label className="field" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <input
                type="checkbox"
                checked={selected.active}
                style={{ width: 18, minHeight: 18 }}
                onChange={(event) => setSelected({ ...selected, active: event.target.checked })}
              />
              Active
            </label>
            <button className="btn primary" type="submit">
              Save person
            </button>
          </>
        )}
      </form>
    </div>
  );
}

function SitesTab() {
  const directory = useDirectory();
  const [form, setForm] = useState({ name: "", code: "", kind: "site" as "site" | "jobsite", city: "", address: "" });
  const [error, setError] = useState<string | null>(null);

  async function add(event: React.FormEvent) {
    event.preventDefault();
    try {
      await api("/api/admin/sites", { method: "POST", body: JSON.stringify({ ...form, city: form.city || null, address: form.address || null }) });
      setForm({ name: "", code: "", kind: "site", city: "", address: "" });
      await directory.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add the site.");
    }
  }

  async function toggle(site: Site) {
    await api(`/api/admin/sites/${site.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        name: site.name,
        code: site.code,
        kind: site.kind,
        city: site.city,
        address: site.address ?? null,
        active: !site.active,
      }),
    });
    await directory.reload();
  }

  return (
    <div className="stack">
      {error && <div className="banner bad">{error}</div>}
      <form className="card stack" onSubmit={add}>
        <h2>Add a site or jobsite</h2>
        <div className="grid-2">
          <input required placeholder="Name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          <input required placeholder="Code" value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value })} />
          <select value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value as "site" | "jobsite" })}>
            <option value="site">Site</option>
            <option value="jobsite">Jobsite</option>
          </select>
          <input placeholder="City" value={form.city} onChange={(event) => setForm({ ...form, city: event.target.value })} />
        </div>
        <input placeholder="Address" value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} />
        <button className="btn primary" type="submit">
          Add location
        </button>
      </form>
      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Code</th>
              <th>Kind</th>
              <th>City</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {directory.sites.map((site) => (
              <tr key={site.id}>
                <td>{site.name}</td>
                <td>{site.code}</td>
                <td>{site.kind}</td>
                <td>{site.city}</td>
                <td>
                  <button className="btn-small ghost" type="button" onClick={() => toggle(site)}>
                    {site.active ? "Deactivate" : "Activate"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function DepartmentsTab() {
  const directory = useDirectory();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function add(event: React.FormEvent) {
    event.preventDefault();
    try {
      await api("/api/admin/departments", { method: "POST", body: JSON.stringify({ name, code }) });
      setName("");
      setCode("");
      await directory.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add the department.");
    }
  }

  async function toggle(department: Department) {
    await api(`/api/admin/departments/${department.id}`, {
      method: "PATCH",
      body: JSON.stringify({ name: department.name, code: department.code, active: !department.active }),
    });
    await directory.reload();
  }

  return (
    <div className="stack">
      {error && <div className="banner bad">{error}</div>}
      <form className="card stack" onSubmit={add}>
        <h2>Add a department</h2>
        <div className="grid-2">
          <input required placeholder="Name" value={name} onChange={(event) => setName(event.target.value)} />
          <input required placeholder="Code" value={code} onChange={(event) => setCode(event.target.value)} />
        </div>
        <button className="btn primary" type="submit">
          Add department
        </button>
      </form>
      <div className="card stack">
        {directory.departments.map((department) => (
          <div key={department.id} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
            <span>
              <strong>{department.name}</strong> <span className="muted">{department.code}</span>
            </span>
            <button className="btn-small ghost" type="button" onClick={() => toggle(department)}>
              {department.active ? "Deactivate" : "Activate"}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function PoliciesTab() {
  const directory = useDirectory();
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [selected, setSelected] = useState<Policy | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const result = await api<{ policies: Policy[] }>("/api/admin/policies");
    setPolicies(result.policies);
  }
  useEffect(() => {
    load().catch((err) => setError(err instanceof Error ? err.message : "Could not load policies."));
  }, []);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!selected) return;
    try {
      const result = await api<{ policy: Policy }>(`/api/admin/policies/${selected.id}`, {
        method: "PATCH",
        body: JSON.stringify(selected),
      });
      setSelected(result.policy);
      setMessage("Policy saved. Run accrual from Import & payroll to post anything newly due.");
      await load();
      await directory.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the policy.");
    }
  }

  return (
    <div className="split">
      <div className="card stack">
        {policies.map((policy) => (
          <button key={policy.id} className="btn ghost" type="button" style={{ textAlign: "left" }} onClick={() => setSelected(policy)}>
            <strong>{policy.name}</strong>
            <div className="muted">
              {policy.cadence} · {policy.hoursPerGrant} hrs {policy.active ? "" : "· inactive"}
            </div>
          </button>
        ))}
      </div>
      <form className="card stack" onSubmit={save}>
        <h2>Accrual policy</h2>
        <p className="muted">
          Annual grants the hours once on the grant date. Biweekly grants them every 14 days from the anchor. The cap is the most unused time someone can hold. Carryover is what may move into the next year.
        </p>
        {message && <div className="banner good">{message}</div>}
        {error && <div className="banner bad">{error}</div>}
        {selected && (
          <>
            <label className="field">
              Name
              <input value={selected.name} onChange={(event) => setSelected({ ...selected, name: event.target.value })} />
            </label>
            <label className="field">
              Leave type
              <select value={selected.leaveTypeId} onChange={(event) => setSelected({ ...selected, leaveTypeId: event.target.value })}>
                {directory.leaveTypes.map((type) => (
                  <option key={type.id} value={type.id}>
                    {type.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Cadence
              <select
                value={selected.cadence}
                onChange={(event) => setSelected({ ...selected, cadence: event.target.value as Policy["cadence"] })}
              >
                <option value="annual">Annual grant</option>
                <option value="monthly">Monthly</option>
                <option value="semimonthly">Semimonthly (1st and 15th)</option>
                <option value="biweekly">Biweekly</option>
              </select>
            </label>
            <label className="field">
              Hours per grant
              <input
                type="number"
                step="0.01"
                value={selected.hoursPerGrant}
                onChange={(event) => setSelected({ ...selected, hoursPerGrant: Number(event.target.value) })}
              />
            </label>
            <div className="grid-2">
              <label className="field">
                Cap hours (blank = none)
                <input
                  type="number"
                  step="0.01"
                  value={selected.capHours ?? ""}
                  onChange={(event) => setSelected({ ...selected, capHours: event.target.value === "" ? null : Number(event.target.value) })}
                />
              </label>
              <label className="field">
                Carryover max (blank = all)
                <input
                  type="number"
                  step="0.01"
                  value={selected.carryoverMaxHours ?? ""}
                  onChange={(event) =>
                    setSelected({ ...selected, carryoverMaxHours: event.target.value === "" ? null : Number(event.target.value) })
                  }
                />
              </label>
            </div>
            {selected.cadence === "annual" && (
              <div className="grid-2">
                <label className="field">
                  Grant month
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={selected.grantMonth ?? 1}
                    onChange={(event) => setSelected({ ...selected, grantMonth: Number(event.target.value) })}
                  />
                </label>
                <label className="field">
                  Grant day
                  <input
                    type="number"
                    min={1}
                    max={28}
                    value={selected.grantDay ?? 1}
                    onChange={(event) => setSelected({ ...selected, grantDay: Number(event.target.value) })}
                  />
                </label>
              </div>
            )}
            {selected.cadence === "biweekly" && (
              <label className="field">
                Anchor date
                <input
                  type="date"
                  value={selected.anchorDate ?? ""}
                  onChange={(event) => setSelected({ ...selected, anchorDate: event.target.value || null })}
                />
              </label>
            )}
            <label className="field" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <input
                type="checkbox"
                checked={selected.active}
                style={{ width: 18, minHeight: 18 }}
                onChange={(event) => setSelected({ ...selected, active: event.target.checked })}
              />
              Active
            </label>
            <button className="btn primary" type="submit">
              Save policy
            </button>
          </>
        )}
      </form>
    </div>
  );
}

function HolidaysTab() {
  const directory = useDirectory();
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function add(event: React.FormEvent) {
    event.preventDefault();
    try {
      await api("/api/admin/holidays", { method: "POST", body: JSON.stringify({ name, date, siteId: null }) });
      setName("");
      setDate("");
      await directory.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add the holiday.");
    }
  }

  async function remove(holiday: Holiday) {
    await api(`/api/admin/holidays/${holiday.id}`, { method: "DELETE" });
    await directory.reload();
  }

  return (
    <div className="stack">
      {error && <div className="banner bad">{error}</div>}
      <form className="card stack" onSubmit={add}>
        <h2>Add a company holiday</h2>
        <div className="grid-2">
          <input required placeholder="Name" value={name} onChange={(event) => setName(event.target.value)} />
          <input required type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        </div>
        <button className="btn primary" type="submit">
          Add holiday
        </button>
      </form>
      <div className="card stack">
        {directory.holidays.map((holiday) => (
          <div key={holiday.id} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
            <span>
              <strong>{holiday.name}</strong>
              <span className="muted"> · {formatLong(holiday.date)}</span>
            </span>
            <button className="btn-small ghost" type="button" onClick={() => remove(holiday)}>
              Remove
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function BalancesTab() {
  const directory = useDirectory();
  const [users, setUsers] = useState<User[]>([]);
  const [query, setQuery] = useState("");
  const [personId, setPersonId] = useState("");
  const [year, setYear] = useState(new Date().getFullYear());
  const [balances, setBalances] = useState<Balance[]>([]);
  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [leaveTypeId, setLeaveTypeId] = useState("");
  const [hours, setHours] = useState("");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ users: User[] }>("/api/admin/users")
      .then((result) => {
        setUsers(result.users);
        const cody = result.users.find((person) => person.email === "cody.guidry@setxind.com");
        setPersonId((current) => current || cody?.id || result.users[0]?.id || "");
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load people."));
  }, []);

  useEffect(() => {
    if (!personId) return;
    api<{ balances: Balance[]; entries: LedgerEntry[] }>(`/api/balances/${personId}?year=${year}`)
      .then((result) => {
        setBalances(result.balances);
        setEntries(result.entries);
        setLeaveTypeId((current) => current || result.balances[0]?.leaveTypeId || "");
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load balances."));
  }, [personId, year]);

  const shown = useMemo(
    () =>
      users.filter((person) => `${person.name} ${person.email}`.toLowerCase().includes(query.toLowerCase())).slice(0, 40),
    [users, query],
  );
  const person = users.find((item) => item.id === personId);

  async function adjust(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await api("/api/admin/adjustments", {
        method: "POST",
        body: JSON.stringify({ userId: personId, leaveTypeId, year, hours: Number(hours), note }),
      });
      setMessage("Adjustment posted to the ledger.");
      setHours("");
      setNote("");
      const result = await api<{ balances: Balance[]; entries: LedgerEntry[] }>(`/api/balances/${personId}?year=${year}`);
      setBalances(result.balances);
      setEntries(result.entries);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not post the adjustment.");
    }
  }

  return (
    <div className="split">
      <div className="stack">
        <input placeholder="Find a person" value={query} onChange={(event) => setQuery(event.target.value)} />
        <div className="card" style={{ padding: 0, maxHeight: 640, overflow: "auto" }}>
          {shown.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setPersonId(item.id)}
              style={{
                display: "block",
                width: "100%",
                textAlign: "left",
                background: item.id === personId ? "#f3f7fb" : "transparent",
                border: 0,
                borderBottom: "1px solid var(--line)",
                padding: "10px 12px",
              }}
            >
              <strong>{item.name}</strong>
              <div className="muted">{item.site?.name}</div>
            </button>
          ))}
        </div>
      </div>
      <div className="stack">
        <div className="page-head">
          <div>
            <p className="kicker">{person?.employeeNumber}</p>
            <h2 style={{ fontSize: 28 }}>{person?.name ?? "Balances"}</h2>
            <div className="muted">{person?.email}</div>
          </div>
          <label className="field" style={{ width: 120 }}>
            Year
            <input type="number" value={year} onChange={(event) => setYear(Number(event.target.value))} />
          </label>
        </div>
        {message && <div className="banner good">{message}</div>}
        {error && <div className="banner bad">{error}</div>}
        <div className="grid-balances">
          {balances.map((balance) => (
            <article key={balance.leaveTypeId} className="balance" style={{ ["--accent" as string]: balance.leaveType.color }}>
              <strong>{balance.leaveType.name}</strong>
              <div className="num">
                {hoursLabel(balance.available).replace(" hrs", "")}
                <span className="unit"> hrs</span>
              </div>
              <div className="meta-row">
                <span>Accrued {hoursLabel(balance.accrued)}</span>
                <span>Used {hoursLabel(balance.used)}</span>
                <span>Pending {hoursLabel(balance.pending)}</span>
              </div>
            </article>
          ))}
        </div>
        <form className="card stack" onSubmit={adjust}>
          <h2>Manual adjustment</h2>
          <p className="muted">Positive hours add time. Negative hours remove it. Every change is stored in the ledger with your name.</p>
          <div className="grid-2">
            <label className="field">
              Type
              <select value={leaveTypeId} onChange={(event) => setLeaveTypeId(event.target.value)}>
                {directory.leaveTypes
                  .filter((type) => type.requiresBalance)
                  .map((type) => (
                    <option key={type.id} value={type.id}>
                      {type.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="field">
              Hours
              <input required type="number" step="0.01" value={hours} onChange={(event) => setHours(event.target.value)} />
            </label>
          </div>
          <label className="field">
            Note
            <input required minLength={3} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Why this balance is changing" />
          </label>
          <button className="btn primary" type="submit">
            Post adjustment
          </button>
        </form>
        <div className="card table-wrap">
          <h2>Ledger</h2>
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>Reason</th>
                <th>Hours</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id}>
                  <td>{formatWhen(entry.createdAt)}</td>
                  <td>{reasonLabel(entry.reason)}</td>
                  <td className={entry.amountHours < 0 ? "negative" : "positive"}>{signedHours(entry.amountHours)}</td>
                  <td>{entry.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function DataTab() {
  const [employees, setEmployees] = useState("email,name,role,site_code,department_code,manager_email,employee_number,active\n");
  const [balances, setBalances] = useState("email,leave_type_code,year,hours,note\n");
  const [from, setFrom] = useState(`${new Date().getFullYear()}-12-01`);
  const [to, setTo] = useState(`${new Date().getFullYear()}-12-31`);
  const [asOf, setAsOf] = useState(new Date().toISOString().slice(0, 10));
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<Array<Record<string, string | number | null>>>([]);

  async function importEmployees(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      const result = await api<{ created: number; updated: number; errors: Array<{ line: number; message: string }> }>(
        "/api/admin/import/employees",
        { method: "POST", body: JSON.stringify({ csv: employees }) },
      );
      setMessage(`People import: ${result.created} added, ${result.updated} updated, ${result.errors.length} errors.`);
      if (result.errors[0]) setError(`Line ${result.errors[0].line}: ${result.errors[0].message}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import failed.");
    }
  }

  async function importBalances(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      const result = await api<{ adjusted: number; unchanged: number; errors: Array<{ line: number; message: string }> }>(
        "/api/admin/import/balances",
        { method: "POST", body: JSON.stringify({ csv: balances }) },
      );
      setMessage(`Balances: ${result.adjusted} adjusted, ${result.unchanged} already matched, ${result.errors.length} errors.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import failed.");
    }
  }

  async function previewPayroll(event: React.FormEvent) {
    event.preventDefault();
    const result = await api<{ rows: Array<Record<string, string | number | null>> }>(`/api/admin/payroll?from=${from}&to=${to}`);
    setRows(result.rows);
  }

  async function downloadPayroll() {
    const response = await fetch(`/api/admin/payroll?from=${from}&to=${to}&format=csv`, { credentials: "include" });
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `sti-time-off-${from}-to-${to}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function runAccrual() {
    setError(null);
    try {
      const result = await api<{ grantsPosted: number; hoursGranted: number; hoursForfeited: number; yearsOpened: number }>(
        "/api/admin/accrual/run",
        { method: "POST", body: JSON.stringify({ asOf }) },
      );
      setMessage(
        `Accrual through ${asOf}: ${result.grantsPosted} grants, ${result.hoursGranted} hours posted, ${result.hoursForfeited} forfeited at the cap, ${result.yearsOpened} balances opened for the year.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Accrual run failed.");
    }
  }

  return (
    <div className="stack">
      {message && <div className="banner good">{message}</div>}
      {error && <div className="banner bad">{error}</div>}
      <form className="card stack" onSubmit={importEmployees}>
        <h2>Import people</h2>
        <p className="muted">Upserts by email. Manager emails are applied after every row exists. Addresses must be on the company domain.</p>
        <textarea value={employees} onChange={(event) => setEmployees(event.target.value)} />
        <button className="btn primary" type="submit">
          Import people
        </button>
      </form>
      <form className="card stack" onSubmit={importBalances}>
        <h2>Import starting balances</h2>
        <p className="muted">Hours is the available balance you want them to have. Running the file again will not double it.</p>
        <textarea value={balances} onChange={(event) => setBalances(event.target.value)} />
        <button className="btn primary" type="submit">
          Import balances
        </button>
      </form>
      <form className="card stack" onSubmit={previewPayroll}>
        <h2>Payroll export</h2>
        <p className="muted">Approved time off that overlaps the dates, ready for payroll.</p>
        <div className="grid-2">
          <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
          <input type="date" value={to} onChange={(event) => setTo(event.target.value)} />
        </div>
        <div className="actions">
          <button className="btn navy" type="submit">
            Preview
          </button>
          <button className="btn ghost" type="button" onClick={downloadPayroll}>
            Download CSV
          </button>
        </div>
        {rows.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Type</th>
                  <th>Dates</th>
                  <th>Hours</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 12).map((row, index) => (
                  <tr key={index}>
                    <td>{row.name}</td>
                    <td>{row.leave_type}</td>
                    <td>
                      {row.start_date} – {row.end_date}
                    </td>
                    <td>{row.hours}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > 12 && <p className="muted">{rows.length - 12} more in the CSV.</p>}
          </div>
        )}
      </form>
      <div className="card stack">
        <h2>Post accruals</h2>
        <p className="muted">
          Posts whatever the active policies say is due through this date, and opens that year from last year’s unused balance once. Running it again does not double-post.
        </p>
        <div className="actions">
          <input type="date" style={{ maxWidth: 200 }} value={asOf} onChange={(event) => setAsOf(event.target.value)} />
          <button className="btn navy" type="button" onClick={runAccrual}>
            Run accrual
          </button>
        </div>
      </div>
    </div>
  );
}

function AuditTab() {
  const [entries, setEntries] = useState<Array<{ id: string; action: string; actorName: string | null; createdAt: string; details: unknown }>>([]);
  useEffect(() => {
    api<{ entries: typeof entries }>("/api/admin/audit")
      .then((result) => setEntries(result.entries))
      .catch(() => undefined);
  }, []);
  return (
    <div className="card table-wrap">
      <table>
        <thead>
          <tr>
            <th>When</th>
            <th>Who</th>
            <th>Action</th>
            <th>Details</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.id}>
              <td>{formatWhen(entry.createdAt)}</td>
              <td>{entry.actorName ?? "System"}</td>
              <td>{entry.action}</td>
              <td className="muted">{JSON.stringify(entry.details)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
