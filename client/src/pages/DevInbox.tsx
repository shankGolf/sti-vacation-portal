import { useEffect, useState } from "react";
import { api } from "../api";

type Mail = { id: string; to: string; subject: string; text: string; provider: string; createdAt: string };

export function DevInboxPage() {
  const [emails, setEmails] = useState<Mail[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = "Dev inbox · STI Time Off";
    api<{ emails: Mail[] }>("/api/dev/emails")
      .then((result) => setEmails(result.emails))
      .catch((err) => setError(err instanceof Error ? err.message : "Inbox is unavailable."));
  }, []);

  return (
    <div>
      <div className="page-head">
        <div>
          <p className="kicker">EMAIL_PROVIDER=console</p>
          <h1>Dev inbox</h1>
        </div>
      </div>
      <p className="muted">Messages stay here instead of leaving the building. Approval links open the same page a manager would get from Gmail.</p>
      {error && <div className="banner bad">{error}</div>}
      <div className="stack" style={{ marginTop: 12 }}>
        {emails.map((email) => (
          <article key={email.id} className="card">
            <button className="btn ghost" style={{ width: "100%", textAlign: "left" }} onClick={() => setOpen(open === email.id ? null : email.id)}>
              <strong>{email.subject}</strong>
              <div className="muted">To {email.to}</div>
            </button>
            {open === email.id && (
              <pre style={{ whiteSpace: "pre-wrap", fontFamily: "var(--font)", marginBottom: 0 }}>{linkify(email.text)}</pre>
            )}
          </article>
        ))}
        {emails.length === 0 && !error && <div className="card muted">No messages yet.</div>}
      </div>
    </div>
  );
}

function linkify(text: string) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return parts.map((part, index) =>
    part.startsWith("http") ? (
      <a key={index} href={part}>
        {part}
      </a>
    ) : (
      <span key={index}>{part}</span>
    ),
  );
}
