import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { DirectoryProvider } from "../directory";
import { roleLabel } from "../format";

function Brand({ light = false }: { light?: boolean }) {
  return (
    <NavLink to="/" className="brand" style={light ? undefined : { color: "inherit" }}>
      <span className="brand-mark" aria-hidden="true">
        <svg width="26" height="26" viewBox="0 0 26 26" fill="none">
          <path d="M4 19.5h18" stroke="#e3a008" strokeWidth="1.6" />
          <text x="13" y="15" textAnchor="middle" fill="#f7f3ea" fontFamily="Georgia, serif" fontSize="9">
            STI
          </text>
        </svg>
      </span>
      <span>
        <div className="brand-name">STI Time Off</div>
        <div className="brand-sub">SETX Industries</div>
      </span>
    </NavLink>
  );
}

export function Layout() {
  const { user, logout, devAuth } = useAuth();
  const location = useLocation();
  const [queue, setQueue] = useState(0);
  const [menu, setMenu] = useState(false);
  const manager = user?.role === "manager" || user?.role === "hr_admin";
  const hr = user?.role === "hr_admin";

  useEffect(() => {
    if (!manager) return;
    api<{ count: number }>("/api/requests/queue/count")
      .then((result) => setQueue(result.count))
      .catch(() => undefined);
  }, [manager, location.pathname]);

  useEffect(() => {
    setMenu(false);
  }, [location.pathname]);

  const links = [
    { to: "/", label: "Home", end: true },
    { to: "/request", label: "Request", end: false },
    { to: "/requests", label: "My requests", end: false },
    { to: "/calendar", label: "Calendar", end: false },
    { to: "/holidays", label: "Holidays", end: false },
  ];

  return (
    <DirectoryProvider>
      <div className="shell">
        <aside className="sidebar">
          <Brand />
          <nav className="nav">
            {links.map((link) => (
              <NavLink key={link.to} to={link.to} end={link.end}>
                {link.label}
              </NavLink>
            ))}
            {manager && (
              <NavLink to="/queue">
                Approvals
                {queue > 0 && <span className="badge">{queue}</span>}
              </NavLink>
            )}
            {hr && <NavLink to="/admin">Admin</NavLink>}
            {devAuth && <NavLink to="/dev/inbox">Dev inbox</NavLink>}
          </nav>
          <div className="sidebar-foot">
            <div className="who">
              <strong>{user?.name}</strong>
              {roleLabel(user?.role ?? "employee")}
              {user?.site ? ` · ${user.site.name}` : ""}
            </div>
            <button className="btn ghost" style={{ color: "white", borderColor: "rgba(255,255,255,0.2)", width: "100%" }} onClick={() => logout()}>
              Sign out
            </button>
          </div>
        </aside>
        <div className="main">
          <div className="topbar">
            <Brand light />
            <button className="icon-btn menu-only" aria-label="Menu" onClick={() => setMenu(true)}>
              Menu
            </button>
          </div>
          <div className="content">
            <Outlet />
          </div>
        </div>
        <nav className="tabbar" aria-label="Primary">
          <NavLink to="/" end>
            Home
          </NavLink>
          <NavLink to="/request">Request</NavLink>
          <NavLink to="/calendar">Calendar</NavLink>
          {manager ? (
            <NavLink to="/queue">
              Queue
              {queue > 0 && <span className="badge dot">{queue}</span>}
            </NavLink>
          ) : (
            <NavLink to="/requests">Mine</NavLink>
          )}
          <button type="button" onClick={() => setMenu(true)}>
            More
          </button>
        </nav>
        {menu && (
          <div className="menu-sheet" onClick={() => setMenu(false)}>
            <div className="menu-card" onClick={(event) => event.stopPropagation()}>
              <div style={{ padding: "8px 10px 12px" }}>
                <strong>{user?.name}</strong>
                <div className="muted">{user?.email}</div>
              </div>
              <NavLink to="/requests">My requests</NavLink>
              <NavLink to="/holidays">Holidays</NavLink>
              {manager && <NavLink to="/queue">Approval queue</NavLink>}
              {hr && <NavLink to="/admin">Admin</NavLink>}
              {devAuth && <NavLink to="/dev/inbox">Dev inbox</NavLink>}
              <button className="menu-link" onClick={() => logout()}>
                Sign out
              </button>
            </div>
          </div>
        )}
      </div>
    </DirectoryProvider>
  );
}
