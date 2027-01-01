import { Loading } from "./components/Loading";
import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

import { AuthProvider, RequireAuth, useAuth } from "./auth";
import { ErrorBoundary } from "./components/ErrorBoundary";
import "./fonts";
import "./index.css";

// Set the theme before the first paint: the saved choice, otherwise the system light/dark setting.
try {
  const saved = localStorage.getItem("theme");
  const system = window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", saved === "light" || saved === "dark" ? saved : system);
} catch {
  /* storage unavailable */
}

import { warmRoute } from "./lib/workspaceRoutes";
import { LoginPage } from "./pages/LoginPage";

const Landing = lazy(() => import("./pages/Landing").then(m => ({ default: m.Landing })));
const StartPage = lazy(() => import("./pages/StartPage").then(m => ({ default: m.StartPage })));
const IncomingCall = lazy(() => import("./components/IncomingCall").then(m => ({ default: m.IncomingCall })));

// Overlap a direct workspace visit with session verification.
warmRoute(window.location.pathname);

// Keep sign-in and Home small. Fetch feature code when its route opens.
const PaidPage = lazy(() => import("./pages/PaidPage").then((m) => ({ default: m.PaidPage })));
const DialPage = lazy(() => import("./pages/DialPage").then((m) => ({ default: m.DialPage })));
const FaceToFacePage = lazy(() => import("./pages/FaceToFacePage").then((m) => ({ default: m.FaceToFacePage })));
const JoinPage = lazy(() => import("./pages/JoinPage").then((m) => ({ default: m.JoinPage })));
const MeetingDetailPage = lazy(() => import("./pages/MeetingDetailPage").then((m) => ({ default: m.MeetingDetailPage })));
const MeetingPrintPage = lazy(() => import("./pages/MeetingPrintPage").then((m) => ({ default: m.MeetingPrintPage })));
const MeetingsPage = lazy(() => import("./pages/MeetingsPage").then((m) => ({ default: m.MeetingsPage })));
const NewCallPage = lazy(() => import("./pages/NewCallPage").then((m) => ({ default: m.NewCallPage })));
const SettingsPage = lazy(() => import("./pages/SettingsPage").then((m) => ({ default: m.SettingsPage })));
const SummaryPage = lazy(() => import("./pages/SummaryPage").then((m) => ({ default: m.SummaryPage })));
const TranslatePage = lazy(() => import("./pages/TranslatePage").then((m) => ({ default: m.TranslatePage })));
const BusinessPage = lazy(() => import("./pages/BusinessPage").then((m) => ({ default: m.BusinessPage })));
const GuidePage = lazy(() => import("./pages/GuidePage").then((m) => ({ default: m.GuidePage })));
const LegalPage = lazy(() => import("./pages/LegalPage").then((m) => ({ default: m.LegalPage })));
const CounterPage = lazy(() => import("./pages/CounterPage").then((m) => ({ default: m.CounterPage })));
const CallPage = lazy(() => import("./pages/CallPage").then((m) => ({ default: m.CallPage })));
const NewMeetingPage = lazy(() => import("./pages/NewMeetingPage").then((m) => ({ default: m.NewMeetingPage })));
const AdminDashboardPage = lazy(() => import("./pages/admin/AdminDashboardPage").then((m) => ({ default: m.AdminDashboardPage })));
const AdminUsersPage = lazy(() => import("./pages/admin/AdminUsersPage").then((m) => ({ default: m.AdminUsersPage })));
const AdminPlansPage = lazy(() => import("./pages/admin/AdminPlansPage").then((m) => ({ default: m.AdminPlansPage })));
const AdminKeysPage = lazy(() => import("./pages/admin/AdminKeysPage").then((m) => ({ default: m.AdminKeysPage })));

/** Admin pages: the server enforces staff-only access; this just hides them from other users. */
function AdminOnly({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  return user?.is_staff ? <>{children}</> : <Navigate to="/start" replace />;
}
const admin = (el: React.ReactNode) => guard(<AdminOnly>{el}</AdminOnly>);

const guard = (el: React.ReactNode, receiveCalls = true) => (
  <RequireAuth>
    {receiveCalls && <Suspense fallback={null}><IncomingCall /></Suspense>}
    <Suspense fallback={<Loading full/>}>{el}</Suspense>
  </RequireAuth>
);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <ErrorBoundary><Routes>
          <Route path="/" element={<Suspense fallback={<Loading full />}><Landing /></Suspense>} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/how-it-works" element={<Suspense fallback={<Loading full />}><GuidePage /></Suspense>} />
          {(["privacy", "terms", "refund", "contact", "delete-account"] as const).map((doc) => (
            <Route key={doc} path={`/${doc}`} element={<Suspense fallback={<Loading full />}><LegalPage doc={doc} /></Suspense>} />
          ))}
          <Route path="/contacts" element={<Navigate to="/dial?tab=contacts" replace />} />
          <Route path="/start" element={guard(<StartPage />)} />
          <Route path="/new" element={guard(<NewCallPage />)} />
          <Route path="/join/:code" element={guard(<JoinPage />)} />
          <Route path="/call/:code" element={guard(<CallPage />, false)} />
          <Route path="/call/:code/summary" element={guard(<SummaryPage />)} />
          <Route path="/settings" element={guard(<SettingsPage />)} />
          <Route path="/translate" element={guard(<TranslatePage />)} />
          <Route path="/dial" element={guard(<DialPage />)} />
          <Route path="/business" element={guard(<BusinessPage />)} />
          <Route path="/counter" element={<Suspense fallback={<main role="status" className="p-10 text-center">Opening counter…</main>}><CounterPage /></Suspense>} />
          <Route path="/face" element={guard(<FaceToFacePage />)} />
          <Route path="/meetings" element={guard(<MeetingsPage />)} />
          <Route path="/meetings/new" element={guard(<NewMeetingPage />)} />
          <Route path="/meetings/:id" element={guard(<MeetingDetailPage />)} />
          <Route path="/meetings/:id/print" element={guard(<MeetingPrintPage />, false)} />
          <Route path="/plans" element={<Navigate to="/settings#usage" replace />} />
          <Route path="/paid" element={<PaidPage />} />
          <Route path="/admin" element={admin(<AdminDashboardPage />)} />
          <Route path="/admin/users" element={admin(<AdminUsersPage />)} />
          <Route path="/admin/plans" element={admin(<AdminPlansPage />)} />
          <Route path="/admin/keys" element={admin(<AdminKeysPage />)} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes></ErrorBoundary>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
