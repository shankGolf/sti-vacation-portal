import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { formatRange, hoursLabel, portionLabel } from "../format";
import type { TimeRequest } from "../types";

export function QueuePage() {
  const { user } = useAuth();
  const [requests, setRequests] = useState<TimeRequest[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const result = await api<{ requests: TimeRequest[] }>("/api/requests?scope=team&status=pending");
    setRequests(result.requests);
  }

  useEffect(() => {
    document.title = "Approvals · STI Time Off";
    load().catch((err) => setError(err instanceof Error ? err.message : "Could not load the queue."));
  }, []);

  if (user && user.role === "employee") {
    return <div className="banner info">The approval queue is for managers and HR.</div>;
  }

  async function decide(request: TimeRequest, decision: "approve" | "deny") {
    setBusy(request.id);
    setError(null);
    try {
      await api(`/api/requests/${request.id}/decide`, {
        method: "POST",
        body: JSON.stringify({ decision, note: notes[request.id] || null }),
      });
      setMessage(`${decision === "approve" ? "Approved" : "Denied"} ${request.employee.name}.`);
      setOpen(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save that decision.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <p className="kicker">{user?.role === "hr_admin" ? "Company queue" : "Your team"}</p>
          <h1>Approvals</h1>
        </div>
      </div>
      {message && <div className="banner good" style={{ marginBottom: 12 }}>{message}</div>}
      {error && <div className="banner bad" style={{ marginBottom: 12 }}>{error}</div>}
      {requests.length === 0 && <div className="card">The queue is clear.</div>}
      <div className="stack">
        {requests.map((request) => (
          <article key={request.id} className="card queue-card" style={{ ["--accent" as string]: request.leaveType.color }}>
            <div>
              <div className="muted">{request.employee.siteName} · {request.employee.departmentName}</div>
              <div className="person">{request.employee.name}</div>
              <div>
                <strong>{request.leaveType.name}</strong> · {formatRange(request.startDate, request.endDate)}
              </div>
              <div className="muted">
                {portionLabel(request.portion)} · {hoursLabel(request.hours)}
              </div>
              {request.note && <p className="quote">“{request.note}”</p>}
              <Link to={`/requests/${request.id}`}>Details</Link>
            </div>
            <div className="stack">
              {open === request.id && (
                <textarea
                  placeholder="Note, optional"
                  value={notes[request.id] ?? ""}
                  onChange={(event) => setNotes((current) => ({ ...current, [request.id]: event.target.value }))}
                />
              )}
              <div className="actions">
                <button className="btn good" disabled={busy === request.id} onClick={() => decide(request, "approve")}>
                  Approve
                </button>
                <button className="btn danger" disabled={busy === request.id} onClick={() => (open === request.id ? decide(request, "deny") : setOpen(request.id))}>
                  {open === request.id ? "Confirm deny" : "Deny"}
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
