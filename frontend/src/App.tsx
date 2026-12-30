import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { AppErrorBoundary } from "@/components/ui/AppErrorBoundary";
import { Skeleton } from "@/components/ui";
import { AuthProvider } from "@/features/auth/AuthContext";
import { I18nProvider } from "@/lib/i18n";
import { NotificationsProvider } from "@/lib/notifications";
import {
  AdminProtectedRoute,
  AdminPublicOnlyRoute,
  ProtectedRoute,
  PublicOnlyRoute,
} from "@/features/auth/RouteGuards";

const AdminLoginPage = lazy(() =>
  import("@/features/admin/AdminLoginPage").then((m) => ({ default: m.AdminLoginPage })),
);
const AdminChangePasswordPage = lazy(() =>
  import("@/features/admin/AdminChangePasswordPage").then((m) => ({
    default: m.AdminChangePasswordPage,
  })),
);
const AdminDashboardPage = lazy(() =>
  import("@/features/admin/AdminDashboardPage").then((m) => ({
    default: m.AdminDashboardPage,
  })),
);

const LoginPage = lazy(() =>
  import("@/features/auth/LoginPage").then((m) => ({ default: m.LoginPage })),
);
const RegisterPage = lazy(() =>
  import("@/features/auth/RegisterPage").then((m) => ({ default: m.RegisterPage })),
);
const BusinessOnboardingPage = lazy(() =>
  import("@/features/onboarding/BusinessOnboardingPage").then((m) => ({
    default: m.BusinessOnboardingPage,
  })),
);
const DashboardPage = lazy(() =>
  import("@/pages/DashboardPage").then((m) => ({ default: m.DashboardPage })),
);
const TransactionsPage = lazy(() =>
  import("@/pages/TransactionsPage").then((m) => ({ default: m.TransactionsPage })),
);
const CreateTransactionPage = lazy(() =>
  import("@/features/transactions/CreateTransactionPage").then((m) => ({
    default: m.CreateTransactionPage,
  })),
);
const EditTransactionPage = lazy(() =>
  import("@/features/transactions/EditTransactionPage").then((m) => ({
    default: m.EditTransactionPage,
  })),
);
const TransactionDetailPage = lazy(() =>
  import("@/features/transactions/TransactionDetailPage").then((m) => ({
    default: m.TransactionDetailPage,
  })),
);
const DocumentsPage = lazy(() =>
  import("@/pages/DocumentsPage").then((m) => ({ default: m.DocumentsPage })),
);
const ExtractionReviewPage = lazy(() =>
  import("@/features/documents/ExtractionReviewPage").then((m) => ({
    default: m.ExtractionReviewPage,
  })),
);
const VerificationPage = lazy(() =>
  import("@/pages/VerificationPage").then((m) => ({ default: m.VerificationPage })),
);
const EvidenceIntelligencePage = lazy(() =>
  import("@/pages/EvidenceIntelligencePage").then((m) => ({
    default: m.EvidenceIntelligencePage,
  })),
);
const ReadinessPage = lazy(() =>
  import("@/pages/ReadinessPage").then((m) => ({ default: m.ReadinessPage })),
);
const ReportsPage = lazy(() =>
  import("@/pages/ReportsPage").then((m) => ({ default: m.ReportsPage })),
);
const SettingsPage = lazy(() =>
  import("@/pages/SettingsPage").then((m) => ({ default: m.SettingsPage })),
);

function RouteLoadingFallback() {
  return (
    <div className="space-y-4 p-4 sm:p-6">
      <Skeleton className="h-24 w-full rounded-2xl" />
      <div className="grid gap-4 sm:grid-cols-3">
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-28 rounded-2xl" />
      </div>
    </div>
  );
}

export function App() {
  return (
    <AppErrorBoundary>
      <I18nProvider>
        <NotificationsProvider>
          <AuthProvider>
            <BrowserRouter>
              <Suspense fallback={<RouteLoadingFallback />}>
          <Routes>
            <Route path="/" element={<Navigate to="/dashboard" replace />} />

            <Route element={<PublicOnlyRoute />}>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
            </Route>

            <Route element={<AdminPublicOnlyRoute />}>
              <Route path="/admin/login" element={<AdminLoginPage />} />
            </Route>

            <Route element={<AdminProtectedRoute allowPasswordReset />}>
              <Route path="/admin/change-password" element={<AdminChangePasswordPage />} />
            </Route>

            <Route element={<AdminProtectedRoute />}>
              <Route path="/admin" element={<AdminDashboardPage />} />
            </Route>

            <Route element={<ProtectedRoute />}>
              <Route path="/onboarding" element={<BusinessOnboardingPage />} />
              <Route element={<AppShell />}>
                <Route path="/dashboard" element={<DashboardPage />} />
                <Route path="/transactions" element={<TransactionsPage />} />
                <Route path="/transactions/new" element={<CreateTransactionPage />} />
                <Route path="/transactions/:transactionId" element={<TransactionDetailPage />} />
                <Route path="/transactions/:transactionId/edit" element={<EditTransactionPage />} />
                <Route path="/documents" element={<DocumentsPage />} />
                <Route path="/documents/:documentId/review" element={<ExtractionReviewPage />} />
                <Route path="/verification" element={<VerificationPage />} />
                <Route path="/evidence-intelligence" element={<EvidenceIntelligencePage />} />
                <Route
                  path="/evidence-intelligence/:transactionId"
                  element={<EvidenceIntelligencePage />}
                />
                <Route path="/readiness" element={<ReadinessPage />} />
                <Route path="/readiness/:transactionId" element={<ReadinessPage />} />
                <Route path="/reports" element={<ReportsPage />} />
                <Route path="/reports/:transactionId" element={<ReportsPage />} />
                <Route path="/settings" element={<SettingsPage />} />
              </Route>
            </Route>

            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </Suspense>
          </BrowserRouter>
          </AuthProvider>
        </NotificationsProvider>
      </I18nProvider>
    </AppErrorBoundary>
  );
}

export default App;
