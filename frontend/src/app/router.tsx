import { lazy, Suspense } from "react";
import { Navigate, Outlet, Route, Routes } from "react-router-dom";
import { Spinner } from "@/components/ui";
import { useAuth } from "@/providers/auth-provider";

const AppLayout = lazy(() => import("./layout/app-layout").then((module) => ({ default: module.AppLayout })));
const LoginPage = lazy(() => import("@/features/auth/login-page").then((module) => ({ default: module.LoginPage })));
const PasswordPage = lazy(() =>
  import("@/features/auth/password-page").then((module) => ({ default: module.PasswordPage })),
);
const OverviewPage = lazy(() =>
  import("@/features/overview/overview-page").then((module) => ({ default: module.OverviewPage })),
);
const TokensPage = lazy(() => import("@/features/tokens/tokens-page").then((module) => ({ default: module.TokensPage })));
const TokenDetailPage = lazy(() =>
  import("@/features/tokens/token-detail-page").then((module) => ({ default: module.TokenDetailPage })),
);
const DreaminaPage = lazy(() =>
  import("@/features/dreamina/dreamina-page").then((module) => ({ default: module.DreaminaPage })),
);
const DreaminaDetailPage = lazy(() =>
  import("@/features/dreamina/dreamina-detail-page").then((module) => ({ default: module.DreaminaDetailPage })),
);
const JobsPage = lazy(() => import("@/features/jobs/jobs-page").then((module) => ({ default: module.JobsPage })));
const SettingsPage = lazy(() =>
  import("@/features/settings/settings-page").then((module) => ({ default: module.SettingsPage })),
);
const AuditPage = lazy(() => import("@/features/audit/audit-page").then((module) => ({ default: module.AuditPage })));
const RuntimeLogsPage = lazy(() =>
  import("@/features/runtime-logs/runtime-logs-page").then((module) => ({ default: module.RuntimeLogsPage })),
);
const ApiDocsPage = lazy(() =>
  import("@/features/api-docs/api-docs-page").then((module) => ({ default: module.ApiDocsPage })),
);

function FullScreenSpinner() {
  return (
    <div className="grid min-h-screen place-items-center">
      <Spinner />
    </div>
  );
}

function RequireAuth() {
  const { session, loading } = useAuth();
  if (loading) return <FullScreenSpinner />;
  return session ? <Outlet /> : <Navigate to="/login" replace />;
}

export function AppRouter() {
  return (
    <Suspense fallback={<FullScreenSpinner />}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<RequireAuth />}>
          <Route element={<AppLayout />}>
            <Route index element={<Navigate to="/overview" replace />} />
            <Route path="/overview" element={<OverviewPage />} />
            <Route path="/tokens" element={<TokensPage />} />
            <Route path="/tokens/:id" element={<TokenDetailPage />} />
            <Route path="/dreamina" element={<DreaminaPage />} />
            <Route path="/dreamina/:id" element={<DreaminaDetailPage />} />
            <Route path="/jobs" element={<JobsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/audit-logs" element={<AuditPage />} />
            <Route path="/runtime-logs" element={<RuntimeLogsPage />} />
            <Route path="/api-docs" element={<ApiDocsPage />} />
            <Route path="/account/password" element={<PasswordPage />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
