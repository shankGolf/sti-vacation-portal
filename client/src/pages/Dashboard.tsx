import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { formatRange, greeting, hoursLabel, portionLabel, statusLabel } from "../format";
import type { Balance, TimeRequest } from "../types";

type Summary = {
  year: number;
  today: string;
  balances: Balance[];
  upcoming: TimeRequest[];
  recent: TimeRequest[];
  queue: number;
  nextHoliday: { name: string; date: string } | null;
};

export function DashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = "Home · STI Time Off";
    api<Summary>("/api/summary")
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load your time off."));
  }, []);

  if (error) return <div className="banner bad">{error}</div>;
  if (!data || !user) return <div className="loading">Loading your balances…</div>;

  return (
    <div>
      <div className="page-head">
        <div>
          <p className="kicker">{data.year} balance</p>
          <h1>{greeting(user.name)}</h1>
          <p className="muted" style={{ marginTop: 6 }}>
            {user.department?.name ?? "STI Group"}
            {user.site ? ` · ${user.site.name}` : ""}
            {user.manager ? ` · Manager ${user.manager.name}` : ""}
          </p>
        </div>
        <Link to="/request" className="btn primary" style={{ textDecoration: "none", display: "inline-grid", placeItems: "center" }}>
          Request time off
        </Link>
      </div>

      {data.queue > 0 && (
        <Link to="/queue" className="banner warn" style={{ display: "block", marginBottom: 14, textDecoration: "none" }}>
          {data.queue} request{data.queue === 1 ? "" : "s"} waiting on you.
        </Link>
      )}

      <div className="grid-balances">
        {data.balances.map((balance) => (
          <article key={balance.leaveTypeId} className="balance" style={{ ["--accent" as string]: balance.leaveType.color }}>
            <div style={{ fontWeight: 700 }}>{balance.leaveType.name}</div>
            <div className="num">
              {hoursLabel(balance.available).replace(" hrs", "")}
              <span className="unit"> hrs available</span>
            </div>
            <div className="meta-row">
              <span>{hoursLabel(balance.accrued)} accrued</span>
              <span>{hoursLabel(balance.used)} used</span>
              {balance.pending > 0 && <span>{hoursLabel(balance.pending)} pending</span>}
            </div>
          </article>
        ))}
      </div>

      <div className="grid-2" style={{ marginTop: 16 }}>
        <section className="card">
          <h2>Coming up</h2>
          {data.upcoming.length === 0 && <p className="muted">Nothing on the books.</p>}
          <div className="stack">
            {data.upcoming.map((request) => (
              <Link key={request.id} to={`/requests/${request.id}`} style={{ textDecoration: "none", color: "inherit" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <div>
                    <strong>{request.leaveType.name}</strong>
                    <div className="muted">
                      {formatRange(request.startDate, request.endDate)} · {portionLabel(request.portion)} · {hoursLabel(request.hours)}
                    </div>
                  </div>
                  <span className={`pill ${request.status}`}>{statusLabel(request.status)}</span>
                </div>
              </Link>
            ))}
          </div>
        </section>
        <section className="stack">
          <article className="card">
            <h2>Next holiday</h2>
            {data.nextHoliday ? (
              <>
                <strong>{data.nextHoliday.name}</strong>
                <div className="muted">{formatRange(data.nextHoliday.date, data.nextHoliday.date)}</div>
              </>
            ) : (
              <p className="muted">No upcoming company holiday.</p>
            )}
            <Link to="/holidays">Full holiday list</Link>
          </article>
          <article className="card">
            <h2>Recent</h2>
            <div className="stack">
              {data.recent.slice(0, 4).map((request) => (
                <div key={request.id} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <span>
                    {request.leaveType.name}
                    <span className="muted"> · {formatRange(request.startDate, request.endDate)}</span>
                  </span>
                  <span className={`pill ${request.status}`}>{statusLabel(request.status)}</span>
                </div>
              ))}
            </div>
          </article>
        </section>
      </div>
    </div>
  );
}
