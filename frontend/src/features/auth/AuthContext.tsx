import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import {
  adminChangePassword,
  adminLoginAccount,
  adminLogoutAccount,
  fetchAdminSession,
  fetchCurrentSession,
  loginAccount,
  logoutAccount,
  registerAccount,
  registerUnauthorizedHandler,
  setAdminCsrfToken,
  setCsrfToken,
  updateBusinessProfile,
} from "@/lib/api";
import type {
  AdminLoginPayload,
  AdminPasswordChangePayload,
  AdminSessionResponse,
  AuthSessionResponse,
  BusinessPublic,
  BusinessUpdatePayload,
  LoginPayload,
  RegisterPayload,
  UserPublic,
} from "@/types/api";

export type AuthStatus =
  | "loading"
  | "authenticated"
  | "admin_authenticated"
  | "unauthenticated";

interface AuthContextValue {
  status: AuthStatus;
  user: UserPublic | null;
  business: BusinessPublic | null;
  membershipRole: string | null;
  platformRole: string | null;
  mustChangePassword: boolean;
  sessionExpired: boolean;
  refreshSession: () => Promise<void>;
  register: (payload: RegisterPayload) => Promise<AuthSessionResponse>;
  login: (payload: LoginPayload) => Promise<AuthSessionResponse>;
  logout: () => Promise<void>;
  saveBusinessProfile: (payload: BusinessUpdatePayload) => Promise<BusinessPublic>;
  adminLogin: (payload: AdminLoginPayload) => Promise<AdminSessionResponse>;
  adminLogout: () => Promise<void>;
  changeAdminPassword: (payload: AdminPasswordChangePayload) => Promise<AdminSessionResponse>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<UserPublic | null>(null);
  const [business, setBusiness] = useState<BusinessPublic | null>(null);
  const [membershipRole, setMembershipRole] = useState<string | null>(null);
  const [platformRole, setPlatformRole] = useState<string | null>(null);
  const [mustChangePassword, setMustChangePassword] = useState<boolean>(false);
  const [sessionExpired, setSessionExpired] = useState<boolean>(false);

  const applyBusinessSession = useCallback((session: {
    user: UserPublic;
    business: BusinessPublic;
    membership_role: string;
    csrf_token: string;
  }) => {
    setCsrfToken(session.csrf_token);
    setUser(session.user);
    setBusiness(session.business);
    setMembershipRole(session.membership_role);
    setPlatformRole(session.user.platform_role ?? "user");
    setMustChangePassword(Boolean(session.user.must_change_password));
    setSessionExpired(false);
    setStatus("authenticated");
  }, []);

  const applyAdminSession = useCallback((session: AdminSessionResponse) => {
    setAdminCsrfToken(session.csrf_token);
    setUser(session.user);
    setBusiness(null);
    setMembershipRole(null);
    setPlatformRole(session.platform_role);
    setMustChangePassword(session.must_change_password);
    setSessionExpired(false);
    setStatus("admin_authenticated");
  }, []);

  const clearSession = useCallback((expired = false) => {
    setCsrfToken(null);
    setAdminCsrfToken(null);
    setUser(null);
    setBusiness(null);
    setMembershipRole(null);
    setPlatformRole(null);
    setMustChangePassword(false);
    setSessionExpired(expired);
    setStatus("unauthenticated");
  }, []);

  const refreshSession = useCallback(async () => {
    const isAdminPath =
      typeof window !== "undefined" && window.location.pathname.startsWith("/admin");

    if (isAdminPath) {
      try {
        const adminSession = await fetchAdminSession();
        applyAdminSession(adminSession);
        return;
      } catch {
        // Fall through to check if a business user landed on /admin
      }
      try {
        const session = await fetchCurrentSession();
        applyBusinessSession(session);
        return;
      } catch {
        clearSession();
        return;
      }
    }

    try {
      const session = await fetchCurrentSession();
      applyBusinessSession(session);
    } catch {
      clearSession();
    }
  }, [applyAdminSession, applyBusinessSession, clearSession]);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  useEffect(() => {
    registerUnauthorizedHandler((scope) => {
      if (scope === "business" && status === "authenticated") {
        clearSession(true);
      } else if (scope === "admin" && status === "admin_authenticated") {
        clearSession(true);
      }
    });
    return () => {
      registerUnauthorizedHandler(null);
    };
  }, [clearSession, status]);

  const register = useCallback(
    async (payload: RegisterPayload): Promise<AuthSessionResponse> => {
      const session = await registerAccount(payload);
      applyBusinessSession(session);
      return session;
    },
    [applyBusinessSession],
  );

  const login = useCallback(
    async (payload: LoginPayload): Promise<AuthSessionResponse> => {
      const session = await loginAccount(payload);
      applyBusinessSession(session);
      return session;
    },
    [applyBusinessSession],
  );

  const logout = useCallback(async () => {
    try {
      await logoutAccount();
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const saveBusinessProfile = useCallback(
    async (payload: BusinessUpdatePayload): Promise<BusinessPublic> => {
      const updated = await updateBusinessProfile(payload);
      setBusiness(updated);
      return updated;
    },
    [],
  );

  const adminLogin = useCallback(
    async (payload: AdminLoginPayload): Promise<AdminSessionResponse> => {
      const session = await adminLoginAccount(payload);
      applyAdminSession(session);
      return session;
    },
    [applyAdminSession],
  );

  const adminLogout = useCallback(async () => {
    try {
      await adminLogoutAccount();
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const changeAdminPassword = useCallback(
    async (payload: AdminPasswordChangePayload): Promise<AdminSessionResponse> => {
      const session = await adminChangePassword(payload);
      applyAdminSession(session);
      return session;
    },
    [applyAdminSession],
  );

  return (
    <AuthContext.Provider
      value={{
        status,
        user,
        business,
        membershipRole,
        platformRole,
        mustChangePassword,
        sessionExpired,
        refreshSession,
        register,
        login,
        logout,
        saveBusinessProfile,
        adminLogin,
        adminLogout,
        changeAdminPassword,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider.");
  }
  return ctx;
}
