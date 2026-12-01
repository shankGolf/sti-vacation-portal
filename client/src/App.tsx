import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./auth";
import { Layout } from "./components/Layout";
import { AdminPage } from "./pages/Admin";
import { CalendarPage } from "./pages/CalendarPage";
import { DashboardPage } from "./pages/Dashboard";
import { DecidePage } from "./pages/Decide";
import { DevInboxPage } from "./pages/DevInbox";
import { HolidaysPage } from "./pages/Holidays";
import { LoginPage } from "./pages/Login";
import { MyRequestsPage } from "./pages/MyRequests";
import { QueuePage } from "./pages/Queue";
import { RequestDetailPage } from "./pages/RequestDetail";
import { RequestFormPage } from "./pages/RequestForm";

function RequireAuth() {
  const { user, loading } = useAuth();
  if (loading) return <div className="loading">Loading STI Time Off…</div>;
  if (!user) return <Navigate to="/login" replace />;
  return <Layout />;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/decide/:token" element={<DecidePage />} />
      <Route element={<RequireAuth />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/request" element={<RequestFormPage />} />
        <Route path="/requests" element={<MyRequestsPage />} />
        <Route path="/requests/:id" element={<RequestDetailPage />} />
        <Route path="/queue" element={<QueuePage />} />
        <Route path="/calendar" element={<CalendarPage />} />
        <Route path="/holidays" element={<HolidaysPage />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="/dev/inbox" element={<DevInboxPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
