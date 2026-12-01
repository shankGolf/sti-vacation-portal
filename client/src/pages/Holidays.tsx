import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth";
import { useDirectory } from "../directory";
import { formatLong } from "../format";

export function HolidaysPage() {
  const { holidays } = useDirectory();
  const { user } = useAuth();
  useEffect(() => {
    document.title = "Holidays · STI Time Off";
  }, []);
  const years = [...new Set(holidays.map((holiday) => holiday.date.slice(0, 4)))];

  return (
    <div>
      <div className="page-head">
        <div>
          <p className="kicker">Company calendar</p>
          <h1>Holidays</h1>
        </div>
        {user?.role === "hr_admin" && (
          <Link to="/admin?tab=holidays" className="btn ghost" style={{ textDecoration: "none", display: "inline-grid", placeItems: "center" }}>
            Edit
          </Link>
        )}
      </div>
      <p className="muted">These days are not counted when someone requests time off. A holiday that falls on a weekend is listed on the day the company observes it.</p>
      {years.map((year) => (
        <section key={year} className="card" style={{ marginTop: 14 }}>
          <h2>{year}</h2>
          <div className="stack">
            {holidays
              .filter((holiday) => holiday.date.startsWith(year))
              .map((holiday) => (
                <div key={holiday.id} style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                  <strong>{holiday.name}</strong>
                  <span className="muted">
                    {formatLong(holiday.date)}
                    {holiday.siteName ? ` · ${holiday.siteName}` : ""}
                  </span>
                </div>
              ))}
          </div>
        </section>
      ))}
    </div>
  );
}
