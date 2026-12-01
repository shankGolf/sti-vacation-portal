import { useEffect, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { roleLabel } from "../format";
import type { Role } from "../types";

const FEATURED = [
  "shane.trahan@setxind.com",
  "patricia.nguyen@setxind.com",
  "james.boudreaux@setxind.com",
  "dana.hebert@setxind.com",
  "cody.guidry@setxind.com",
  "haley.fontenot@setxind.com",
];

type DemoUser = { email: string; name: string; role: Role; site: string | null; department: string | null };

export function LoginPage() {
  const { user, devAuth, googleEnabled, hostedDomain, loginDev } = useAuth();
  const [params] = useSearchParams();
  const [people, setPeople] = useState<DemoUser[]>([]);
  const [error, setError] = useState(params.get("error"));
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!devAuth) return;
    api<{ users: DemoUser[] }>("/api/auth/dev/users")
      .then((result) => setPeople(result.users))
      .catch(() => undefined);
  }, [devAuth]);

  if (user) return <Navigate to="/" replace />;

  const featured = FEATURED.map((email) => people.find((person) => person.email === email)).filter(Boolean) as DemoUser[];
  const rest = people.filter((person) => !FEATURED.includes(person.email));

  async function enter(email: string) {
    setBusy(email);
    setError(null);
    try {
      await loginDev(email);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="login">
      <section className="login-hero">
        <div>
          <div className="kicker" style={{ color: "#e3a008" }}>
            STI Group · Beaumont, Texas
          </div>
          <h1>Time off for the crews at twelve sites and every jobsite in between.</h1>
        </div>
        <p style={{ maxWidth: 460, color: "#d5e2ea", fontSize: 18 }}>
          Vacation, sick, personal, and the rest. Your manager gets an email. Payroll gets a file. You can do it from the yard on your phone.
        </p>
      </section>
      <section className="login-panel">
        <h2 style={{ fontFamily: "var(--serif)", fontSize: 28, fontWeight: 560 }}>Sign in</h2>
        <p className="muted">Use your @{hostedDomain} Google account.</p>
        {error && <div className="banner bad" style={{ margin: "12px 0" }}>{decodeURIComponent(error)}</div>}
        {googleEnabled ? (
          <a className="btn navy google-btn" href="/api/auth/google">
            Continue with Google
          </a>
        ) : (
          <div className="banner info">Google sign-in is not configured in this environment. Demo accounts are below.</div>
        )}
        {devAuth && (
          <div className="stack" style={{ marginTop: 18 }}>
            <div className="kicker">Demo accounts</div>
            {featured.map((person) => (
              <button key={person.email} className="persona" disabled={busy === person.email} onClick={() => enter(person.email)}>
                <span>
                  <strong>{person.name}</strong>
                  <span className="muted">
                    {roleLabel(person.role)}
                    {person.site ? ` · ${person.site}` : ""}
                  </span>
                </span>
                <span className="muted">{busy === person.email ? "…" : "Enter"}</span>
              </button>
            ))}
            {rest.length > 0 && (
              <details>
                <summary className="muted">Other demo people</summary>
                <div className="stack" style={{ marginTop: 8 }}>
                  {rest.map((person) => (
                    <button key={person.email} className="persona" onClick={() => enter(person.email)}>
                      <span>
                        <strong>{person.name}</strong>
                        <span className="muted">{roleLabel(person.role)} · {person.department}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </details>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
