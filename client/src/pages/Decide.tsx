import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api";
import { formatRange, hoursLabel, portionLabel, statusLabel } from "../format";
import type { TimeRequest } from "../types";

export function DecidePage() {
  const { token } = useParams();
  const [request, setRequest] = useState<TimeRequest | null>(null);
  const [approverName, setApproverName] = useState("");
  const [used, setUsed] = useState(false);
  const [expired, setExpired] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = "Review request · STI Time Off";
    if (!token) return;
    api<{ request: TimeRequest; used: boolean; expired: boolean; approverName: string }>(`/api/requests/decisions/${token}`)
      .then((result) => {
        setRequest(result.request);
        setUsed(result.used);
        setExpired(result.expired);
        setApproverName(result.approverName);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "This link is not valid."));
  }, [token]);

  async function decide(decision: "approve" | "deny") {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api<{ request: TimeRequest }>(`/api/requests/decisions/${token}`, {
        method: "POST",
        body: JSON.stringify({ decision, note }),
      });
      setRequest(result.request);
      setDone(decision === "approve" ? "Approved" : "Denied");
      setUsed(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the decision.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ maxWidth: 640, margin: "0 auto", padding: "28px 16px 48px" }}>
      <p className="kicker">STI Time Off</p>
      <h1>Review request</h1>
      {approverName && <p className="muted">This private link was sent to {approverName}. Opening it does not decide the request.</p>}
      {error && <div className="banner bad">{error}</div>}
      {!request && !error && <div className="loading">Loading…</div>}
      {request && (
        <article className="card stack" style={{ marginTop: 16 }}>
          <div className="person">{request.employee.name}</div>
          <div>
            {request.leaveType.name} · {formatRange(request.startDate, request.endDate)}
          </div>
          <div className="muted">
            {portionLabel(request.portion)} · {hoursLabel(request.hours)} · {request.employee.siteName} · {request.employee.departmentName}
          </div>
          {request.note && <p className="quote">“{request.note}”</p>}
          <span className={`pill ${request.status}`}>{done ?? statusLabel(request.status)}</span>
          {done && <div className="banner good">{request.employee.name.split(" ")[0]} will get an email.</div>}
          {!used && !expired && request.status === "pending" && (
            <>
              <label className="field">
                <span className="label">Note</span>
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
            </>
          )}
          {expired && !used && <div className="banner warn">This link has expired. Sign in and use the approval queue.</div>}
        </article>
      )}
      <p style={{ marginTop: 18 }}>
        <Link to="/login">Sign in to STI Time Off</Link>
      </p>
    </div>
  );
}
