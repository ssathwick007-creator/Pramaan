import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Button, InputField } from "@/components/ui";
import { AuthSplitLayout } from "@/features/auth/AuthSplitLayout";

interface FormErrors {
  email?: string;
  password?: string;
}

export function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const [phaseNotice, setPhaseNotice] = useState<string | null>(null);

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
      if (value.length < 8) return "Password must be at least 8 characters.";
    }
    return undefined;
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextErrors: FormErrors = {
      email: validateField("email", email),
      password: validateField("password", password),
    };
    setErrors(nextErrors);

    if (nextErrors.email || nextErrors.password) {
      setPhaseNotice(null);
      const firstInvalidName = nextErrors.email ? "email" : "password";
      event.currentTarget
        .querySelector<HTMLInputElement>(`input[name="${firstInvalidName}"]`)
        ?.focus();
      return;
    }

    setPhaseNotice(
      "Phase 1 UI validated. Authentication API endpoints are scheduled for Phase 2 — use the Workspace button to inspect the application shell.",
    );
  };

  return (
    <AuthSplitLayout>
      <div className="mx-auto w-full max-w-md space-y-6">
        <div>
          <h1 className="text-2xl font-extrabold tracking-[-0.02em] text-[#0F172A] sm:text-3xl">
            Welcome back
          </h1>
          <p className="mt-1.5 text-sm text-[#475569]">
            Sign in to review transaction evidence and readiness checks.
          </p>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-5" aria-label="Sign in">
          <InputField
            label="Email address"
            name="email"
            type="email"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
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
                className="h-4.5 w-4.5 rounded border-[#94A3B8] accent-[#142B55]"
              />
              <span>Remember me</span>
            </label>
            <span className="text-xs font-medium text-[#64748B]">Reset available in Phase 2</span>
          </div>

          {phaseNotice ? (
            <div
              role="status"
              className="rounded-xl border border-[#2563EB]/25 bg-[#EFF6FF] px-4 py-3 text-xs font-medium text-[#1E3A8A]"
            >
              {phaseNotice}{" "}
              <Link to="/dashboard" className="font-bold underline">
                Open Workspace →
              </Link>
            </div>
          ) : null}

          <Button type="submit" variant="accent" size="lg" fullWidth>
            Sign in
          </Button>
        </form>

        <p className="text-center text-sm text-[#475569]">
          New here?{" "}
          <Link to="/register" className="font-bold text-[#2563EB] hover:underline">
            Create an account
          </Link>
        </p>
      </div>
    </AuthSplitLayout>
  );
}
