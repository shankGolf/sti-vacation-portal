import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { useDirectory } from "../directory";
import { formatRange, hoursLabel, todayISO } from "../format";
import type { Portion, Preview } from "../types";

export function RequestFormPage() {
  const directory = useDirectory();
  const navigate = useNavigate();
  const types = directory.leaveTypes.filter((type) => type.active);
  const [leaveTypeId, setLeaveTypeId] = useState("");
  const [startDate, setStartDate] = useState(todayISO());
  const [endDate, setEndDate] = useState(todayISO());
  const [portion, setPortion] = useState<Portion>("full");
  const [manual, setManual] = useState(false);
  const [hours, setHours] = useState("");
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = "Request time off · STI Time Off";
  }, []);

  useEffect(() => {
    if (!leaveTypeId && types[0]) setLeaveTypeId(types[0].id);
  }, [types, leaveTypeId]);

  useEffect(() => {
    if (!leaveTypeId || !startDate || !endDate) return;
    const handle = window.setTimeout(() => {
      api<Preview>("/api/requests/preview", {
        method: "POST",
        body: JSON.stringify({
          leaveTypeId,
          startDate,
          endDate,
          portion,
          hours: manual && hours ? Number(hours) : null,
        }),
      })
        .then((result) => {
          setPreview(result);
          setError(null);
        })
        .catch((err) => {
          setPreview(null);
          setError(err instanceof Error ? err.message : "Could not calculate those dates.");
        });
    }, 250);
    return () => window.clearTimeout(handle);
  }, [leaveTypeId, startDate, endDate, portion, manual, hours]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await api<{ request: { id: string }; warnings: string[] }>("/api/requests", {
        method: "POST",
        body: JSON.stringify({
          leaveTypeId,
          startDate,
          endDate,
          portion,
          hours: manual && hours ? Number(hours) : null,
          note,
        }),
      });
      navigate(`/requests/${result.request.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the request.");
    } finally {
      setBusy(false);
    }
  }

  const blocked = !preview || preview.errors.length > 0 || busy;

  return (
    <div>
      <div className="page-head">
        <div>
          <p className="kicker">New request</p>
          <h1>Request time off</h1>
        </div>
      </div>
      <form className="request-layout" onSubmit={submit}>
        <div className="card stack">
          <div className="field">
            <span className="label">Type</span>
            <div className="type-grid">
              {types.map((type) => (
                <button
                  key={type.id}
                  type="button"
                  className="type-card"
                  aria-pressed={leaveTypeId === type.id}
                  onClick={() => setLeaveTypeId(type.id)}
                >
                  <span>
                    <span className="swatch" style={{ background: type.color, marginRight: 6 }} />
                    {type.name}
                  </span>
                  <small>{type.requiresBalance ? "Uses a balance" : type.paid ? "Paid, no balance" : "Unpaid"}</small>
                </button>
              ))}
            </div>
          </div>
          <div className="grid-2">
            <label className="field">
              <span className="label">First day</span>
              <input type="date" required value={startDate} onChange={(event) => setStartDate(event.target.value)} />
            </label>
            <label className="field">
              <span className="label">Last day</span>
              <input type="date" required value={endDate} onChange={(event) => setEndDate(event.target.value)} />
            </label>
          </div>
          <div className="field">
            <span className="label">Portion</span>
            <div className="segment">
              {(
                [
                  ["full", "Full day"],
                  ["half_am", "Morning"],
                  ["half_pm", "Afternoon"],
                ] as const
              ).map(([value, label]) => (
                <button key={value} type="button" aria-pressed={portion === value} onClick={() => setPortion(value)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <label className="field" style={{ fontWeight: 500 }}>
            <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input
                type="checkbox"
                checked={manual}
                onChange={(event) => setManual(event.target.checked)}
                style={{ width: 18, minHeight: 18 }}
              />
              Enter hours myself
            </span>
            {manual && (
              <input
                type="number"
                min="0.5"
                step="0.5"
                value={hours}
                onChange={(event) => setHours(event.target.value)}
                placeholder="Hours"
              />
            )}
          </label>
          <label className="field">
            <span className="label">Note for your manager</span>
            <textarea value={note} maxLength={2000} onChange={(event) => setNote(event.target.value)} placeholder="Coverage, where you'll be, anything they should know." />
          </label>
          {error && <div className="banner bad">{error}</div>}
          <button className="btn primary" type="submit" disabled={blocked}>
            {busy ? "Sending…" : "Submit request"}
          </button>
        </div>
        <aside className="card stack">
          <div className="kicker">This request</div>
          <div className="summary-hours">{preview ? hoursLabel(preview.hours) : "—"}</div>
          <div className="muted">
            {preview
              ? `${preview.businessDays} workday${preview.businessDays === 1 ? "" : "s"} · ${preview.portionLabel}`
              : "Pick a type and dates."}
          </div>
          {preview && startDate && endDate && <div>{formatRange(startDate, endDate)}</div>}
          {preview?.balances.map((balance) => (
            <div key={balance.year} className="banner info">
              {balance.year}: {hoursLabel(balance.available)} available, {hoursLabel(balance.remaining)} after this request.
            </div>
          ))}
          {preview?.errors.map((item) => (
            <div key={item} className="banner bad">
              {item}
            </div>
          ))}
          {preview?.warnings.map((item) => (
            <div key={item} className="banner warn">
              {item}
            </div>
          ))}
          {preview && preview.approverNames.length > 0 && preview.errors.length === 0 && (
            <p className="muted">{preview.approverNames.join(", ")} will get an email with a link to approve or deny this.</p>
          )}
          <p className="muted">Weekends and company holidays are not counted. A half day is 4 hours.</p>
        </aside>
      </form>
    </div>
  );
}
