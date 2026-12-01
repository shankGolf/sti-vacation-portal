import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { formatRange, hoursLabel, portionLabel, statusLabel } from "../format";
import type { RequestStatus, TimeRequest } from "../types";

const FILTERS: Array<{ id: string; label: string }> = [
  { id: "all", label: "All" },
  { id: "pending", label: "Pending" },
  { id: "approved", label: "Approved" },
  { id: "denied", label: "Denied" },
  { id: "cancelled", label: "Cancelled" },
];

export function MyRequestsPage() {
  const [requests, setRequests] = useState<TimeRequest[]>([]);
  const [filter, setFilter] = useState("all");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = "My requests · STI Time Off";
    api<{ requests: TimeRequest[] }>("/api/requests?scope=mine")
      .then((result) => setRequests(result.requests))
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load requests."));
  }, []);

  const shown = requests.filter((request) => filter === "all" || request.status === (filter as RequestStatus));

  return (
    <div>
      <div className="page-head">
        <div>
          <p className="kicker">History</p>
          <h1>My requests</h1>
        </div>
        <Link to="/request" className="btn primary" style={{ textDecoration: "none", display: "inline-grid", placeItems: "center" }}>
          New request
        </Link>
      </div>
      <div className="tabs">
        {FILTERS.map((item) => (
          <button key={item.id} type="button" aria-selected={filter === item.id} onClick={() => setFilter(item.id)}>
            {item.label}
          </button>
        ))}
      </div>
      {error && <div className="banner bad">{error}</div>}
      <div className="stack">
        {shown.length === 0 && <div className="card muted">No requests in this view.</div>}
        {shown.map((request) => (
          <Link key={request.id} to={`/requests/${request.id}`} className="card list-card" style={{ textDecoration: "none", color: "inherit" }}>
            <header>
              <div>
                <strong>{request.leaveType.name}</strong>
                <div className="muted">
                  {formatRange(request.startDate, request.endDate)} · {portionLabel(request.portion)} · {hoursLabel(request.hours)}
                </div>
              </div>
              <span className={`pill ${request.status}`}>{statusLabel(request.status)}</span>
            </header>
            {request.note && <p className="quote">“{request.note}”</p>}
          </Link>
        ))}
      </div>
    </div>
  );
}
