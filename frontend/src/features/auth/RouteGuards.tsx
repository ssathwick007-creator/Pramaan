import { Navigate, Outlet, useLocation } from "react-router-dom";
import { Skeleton } from "@/components/ui";
import { useAuth } from "@/features/auth/AuthContext";

function SessionCheckScreen() {
  return (
    <div className="min-h-dvh bg-[#F5F7FA] p-6 sm:p-10">
      <div className="mx-auto max-w-5xl space-y-4">
        <Skeleton className="h-14 w-56 rounded-2xl" />
        <Skeleton className="h-44 w-full rounded-2xl" />
      </div>
    </div>
  );
}

export function ProtectedRoute() {
  const { status, sessionExpired } = useAuth();
  const location = useLocation();

  if (status === "loading") {
    return <SessionCheckScreen />;
  }

  if (status === "admin_authenticated") {
    return <Navigate to="/admin" replace />;
  }

  if (status === "unauthenticated") {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: location.pathname, sessionExpired }}
      />
    );
  }

  return <Outlet />;
}

export function PublicOnlyRoute() {
  const { status, business, mustChangePassword } = useAuth();

  if (status === "loading") {
    return <SessionCheckScreen />;
  }

  if (status === "admin_authenticated") {
    return <Navigate to={mustChangePassword ? "/admin/change-password" : "/admin"} replace />;
  }

  if (status === "authenticated") {
    if (business && !business.onboarding_completed) {
      return <Navigate to="/onboarding" replace />;
    }
    return <Navigate to="/dashboard" replace />;
  }

  return <Outlet />;
}

export function AdminPublicOnlyRoute() {
  const { status, mustChangePassword } = useAuth();

  if (status === "loading") {
    return <SessionCheckScreen />;
  }

  if (status === "admin_authenticated") {
    return <Navigate to={mustChangePassword ? "/admin/change-password" : "/admin"} replace />;
  }

  if (status === "authenticated") {
    return <Navigate to="/dashboard" replace />;
  }

  return <Outlet />;
}

export function AdminProtectedRoute({ allowPasswordReset = false }: { allowPasswordReset?: boolean }) {
  const { status, platformRole, mustChangePassword } = useAuth();

  if (status === "loading") {
    return <SessionCheckScreen />;
  }

  if (status === "authenticated") {
    return <Navigate to="/dashboard" replace />;
  }

  if (status !== "admin_authenticated" || platformRole !== "super_admin") {
    return <Navigate to="/admin/login" replace />;
  }

  if (mustChangePassword && !allowPasswordReset) {
    return <Navigate to="/admin/change-password" replace />;
  }

  if (!mustChangePassword && allowPasswordReset) {
    return <Navigate to="/admin" replace />;
  }

  return <Outlet />;
}
