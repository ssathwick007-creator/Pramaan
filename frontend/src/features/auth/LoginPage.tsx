import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Button, InputField } from "@/components/ui";
import { useAuth } from "@/features/auth/AuthContext";
import { AuthSplitLayout } from "@/features/auth/AuthSplitLayout";
import { ApiRequestError } from "@/lib/api";

interface FormErrors {
  email?: string;
  password?: string;
}

interface LocationState {
  from?: string;
  sessionExpired?: boolean;
}

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as LocationState | null;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    document.title = "Sign in | PRAMAAN";
  }, []);

  const validateField = (field: keyof FormErrors, value: string): string | undefined => {
    if (field === "email") {
      if (!value.trim()) return "Enter your work email address.";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) {
        return "Enter a valid email address (for example, name@company.com).";
      }
    }
    if (field === "password") {
      if (!value) return "Enter your password.";
    }
    return undefined;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;

    const nextErrors: FormErrors = {
      email: validateField("email", email),
      password: validateField("password", password),
    };
    setErrors(nextErrors);

    if (nextErrors.email || nextErrors.password) {
      setServerError(null);
      const firstInvalidName = nextErrors.email ? "email" : "password";
      event.currentTarget
        .querySelector<HTMLInputElement>(`input[name="${firstInvalidName}"]`)
        ?.focus();
      return;
    }

    setIsSubmitting(true);
    setServerError(null);

    try {
      const session = await login({
        email: email.trim(),
        password,
        remember_me: rememberMe,
      });

      if (!session.business.onboarding_completed) {
        navigate("/onboarding", { replace: true });
        return;
      }

      const target =
        state?.from && state.from !== "/login" && state.from !== "/register"
          ? state.from
          : "/dashboard";
      navigate(target, { replace: true });
    } catch (err: unknown) {
      if (err instanceof ApiRequestError) {
        setServerError(err.message);
      } else {
        setServerError("Unable to sign in right now. Please try again.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthSplitLayout>
      <div className="mx-auto w-full max-w-md space-y-6">
        <div>
          <h1 className="text-2xl font-extrabold tracking-[-0.02em] text-[#172B4D] sm:text-3xl">
            Welcome back
          </h1>
          <p className="mt-1.5 text-sm text-[#64748B]">
            Sign in to review transaction evidence and readiness checks.
          </p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-5" aria-label="Sign in">
          {state?.sessionExpired && !serverError ? (
            <div
              role="status"
              className="rounded-xl border border-[#F7D7A2] bg-[#FEF7EC] px-4 py-3 text-sm font-medium text-[#8E5910]"
            >
              Your workspace session expired or was signed out. Sign in to continue.
            </div>
          ) : null}

          {serverError ? (
            <div
              role="alert"
              className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm font-medium text-[#991B1B]"
            >
              {serverError}
            </div>
          ) : null}

          <InputField
            label="Email address"
            name="email"
            type="email"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="next"
            placeholder="finance@supplier.in"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }));
            }}
            onBlur={(e) =>
              setErrors((prev) => ({ ...prev, email: validateField("email", e.target.value) }))
            }
            error={errors.email}
            required
          />

          <InputField
            label="Password"
            name="password"
            type="password"
            autoComplete="current-password"
            placeholder="Enter your password"
            enablePasswordToggle
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }));
            }}
            onBlur={(e) =>
              setErrors((prev) => ({
                ...prev,
                password: validateField("password", e.target.value),
              }))
            }
            error={errors.password}
            required
          />

          <div className="flex items-center justify-between gap-4">
            <label className="inline-flex items-center gap-2 text-sm text-[#334155] cursor-pointer">
              <input
                type="checkbox"
                name="remember"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="h-4.5 w-4.5 rounded border-[#94A3B8] accent-[#2563EB]"
              />
              <span>Remember me for 14 days</span>
            </label>
          </div>

          <Button type="submit" variant="primary" size="lg" fullWidth disabled={isSubmitting}>
            {isSubmitting ? "Signing in…" : "Sign in"}
          </Button>
        </form>

        <div className="space-y-3 text-center">
          <p className="text-sm text-[#64748B]">
            New here?{" "}
            <Link to="/register" className="font-bold text-[#2563EB] hover:underline">
              Create an account
            </Link>
          </p>
          <p className="text-xs text-[#64748B]">
            Platform operations team?{" "}
            <Link to="/admin/login" className="font-semibold text-[#172B4D] hover:text-[#2563EB] hover:underline">
              Admin Console Sign In
            </Link>
          </p>
        </div>
      </div>
    </AuthSplitLayout>
  );
}
