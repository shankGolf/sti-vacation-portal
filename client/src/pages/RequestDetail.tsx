import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { formatRange, formatWhen, hoursLabel, portionLabel, statusLabel } from "../format";
import type { TimeRequest } from "../types";

export function RequestDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [request, setRequest] = useState<TimeRequest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = "Request · STI Time Off";
    if (!id) return;
    api<{ request: TimeRequest }>(`/api/requests/${id}`)
      .then((result) => setRequest(result.request))
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load that request."));
  }, [id]);

  if (error) return <div className="banner bad">{error}</div>;
  if (!request || !user) return <div className="loading">Loading request…</div>;

  const mine = request.employee.id === user.id;
  const canDecide =
    request.status === "pending" &&
    !mine &&
    (user.role === "hr_admin" || (user.role === "manager" && request.employee.managerId === user.id));

  async function cancel() {
    if (!request) return;
    setBusy(true);
    try {
      const result = await api<{ request: TimeRequest }>(`/api/requests/${request.id}/cancel`, { method: "POST" });
      setRequest(result.request);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel.");
    } finally {
      setBusy(false);
    }
  }

  async function decide(decision: "approve" | "deny") {
    if (!request) return;
    setBusy(true);
    try {
      const result = await api<{ request: TimeRequest }>(`/api/requests/${request.id}/decide`, {
        method: "POST",
        body: JSON.stringify({ decision, note }),
      });
      setRequest(result.request);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the decision.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <Link to={mine ? "/requests" : "/queue"}>Back</Link>
      <article className="card stack">
        <div className="page-head" style={{ marginBottom: 0 }}>
          <div>
            <p className="kicker">{request.employee.name}</p>
            <h1>{request.leaveType.name}</h1>
          </div>
          <span className={`pill ${request.status}`}>{statusLabel(request.status)}</span>
        </div>
        <div>
          <strong>{formatRange(request.startDate, request.endDate)}</strong>
          <div className="muted">
            {portionLabel(request.portion)} · {hoursLabel(request.hours)} · {request.businessDays} workday
            {request.businessDays === 1 ? "" : "s"}
          </div>
        </div>
        <div className="meta-row">
          <span>{request.employee.siteName}</span>
          <span>{request.employee.departmentName}</span>
          {request.employee.managerName && <span>Manager {request.employee.managerName}</span>}
        </div>
        {request.note && <p className="quote">“{request.note}”</p>}
        {request.decisionNote && (
          <div className="banner info">
            {request.decidedByName ? `${request.decidedByName}: ` : ""}
            {request.decisionNote}
          </div>
        )}
        <div className="muted">Submitted {formatWhen(request.createdAt)}</div>
        {request.calendarSyncStatus && request.status === "approved" && (
          <div className="muted">Google Calendar: {request.calendarSyncStatus}</div>
        )}
        {mine && request.status === "pending" && (
          <button className="btn danger" disabled={busy} onClick={cancel}>
            Cancel request
          </button>
        )}
        {user.role === "hr_admin" && request.status === "approved" && (
          <button className="btn ghost" disabled={busy} onClick={cancel}>
            Cancel approved request
          </button>
        )}
        {canDecide && (
          <div className="stack">
            <label className="field">
              <span className="label">Note to {request.employee.name.split(" ")[0]}</span>
              <textarea value={note} onChange={(event) => setNote(event.target.value)} />
            </label>
            <div className="actions">
              <button className="btn good" disabled={busy} onClick={() => decide("approve")}>
                Approve
              </button>
              <button className="btn danger" disabled={busy} onClick={() => decide("deny")}>
                Deny
              </button>
            </div>
          </div>
        )}
      </article>
      <button className="btn ghost" onClick={() => navigate(-1)}>
        Done
      </button>
    </div>
  );
}
