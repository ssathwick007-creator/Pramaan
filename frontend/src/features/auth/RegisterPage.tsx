import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button, InputField } from "@/components/ui";
import { useAuth } from "@/features/auth/AuthContext";
import { AuthSplitLayout } from "@/features/auth/AuthSplitLayout";
import { ApiRequestError } from "@/lib/api";

interface RegisterErrors {
  fullName?: string;
  businessName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
  acceptTerms?: string;
}

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [errors, setErrors] = useState<RegisterErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    document.title = "Create Account | PRAMAAN";
  }, []);

  const validateField = (field: keyof RegisterErrors, value: string | boolean): string | undefined => {
    if (field === "fullName") {
      if (typeof value !== "string" || value.trim().length < 2) {
        return "Enter your full name (at least 2 characters).";
      }
    }
    if (field === "businessName") {
      if (typeof value !== "string" || value.trim().length < 2) {
        return "Enter your MSME legal or trade name (at least 2 characters).";
      }
    }
    if (field === "email") {
      if (typeof value !== "string" || !value.trim()) {
        return "Enter your business email address.";
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) {
        return "Enter a valid email address.";
      }
    }
    if (field === "password") {
      const pw = typeof value === "string" ? value : "";
      if (!pw) return "Create a password.";
      if (pw.length < 8) return "Password must be at least 8 characters.";
      if (!/[A-Z]/.test(pw)) return "Include at least one uppercase letter.";
      if (!/[a-z]/.test(pw)) return "Include at least one lowercase letter.";
      if (!/\d/.test(pw)) return "Include at least one number.";
    }
    if (field === "confirmPassword") {
      if (!value) {
        return "Confirm your password.";
      }
      if (value !== password) {
        return "Passwords do not match.";
      }
    }
    if (field === "acceptTerms") {
      if (!value) {
        return "Please accept the terms of service to create your workspace.";
      }
    }
    return undefined;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;

    const nextErrors: RegisterErrors = {
      fullName: validateField("fullName", fullName),
      businessName: validateField("businessName", businessName),
      email: validateField("email", email),
      password: validateField("password", password),
      confirmPassword: validateField("confirmPassword", confirmPassword),
      acceptTerms: validateField("acceptTerms", acceptTerms),
    };
    setErrors(nextErrors);

    if (Object.values(nextErrors).some(Boolean)) {
      setServerError(null);
      const firstInvalidName = (
        ["fullName", "businessName", "email", "password", "confirmPassword", "acceptTerms"] as const
      ).find((field) => Boolean(nextErrors[field]));
      if (firstInvalidName) {
        event.currentTarget
          .querySelector<HTMLInputElement>(`input[name="${firstInvalidName}"]`)
          ?.focus();
      }
      return;
    }

    setIsSubmitting(true);
    setServerError(null);

    try {
      await register({
        full_name: fullName.trim(),
        business_name: businessName.trim(),
        email: email.trim(),
        password,
        confirm_password: confirmPassword,
        accept_terms: acceptTerms,
      });
      navigate("/onboarding", { replace: true });
    } catch (err: unknown) {
      if (err instanceof ApiRequestError) {
        setServerError(err.message);
      } else {
        setServerError("Registration failed. Please check your details and try again.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthSplitLayout>
      <div className="mx-auto w-full max-w-md space-y-5">
        <div>
          <h1 className="text-2xl font-extrabold tracking-[-0.02em] text-[#172B4D] sm:text-3xl">
            Create your Pramaan account
          </h1>
          <p className="mt-1.5 text-sm text-[#64748B]">
            Set up your supplier workspace to organize and verify payment claims.
          </p>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          noValidate
          className="space-y-4"
          aria-label="Create account"
        >
          {serverError ? (
            <div
              role="alert"
              className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm font-medium text-[#991B1B]"
            >
              {serverError}
            </div>
          ) : null}

          <InputField
            label="Full name"
            name="fullName"
            type="text"
            autoComplete="name"
            placeholder="Aarav Mehta"
            value={fullName}
            onChange={(e) => {
              setFullName(e.target.value);
              if (errors.fullName) setErrors((prev) => ({ ...prev, fullName: undefined }));
            }}
            onBlur={(e) =>
              setErrors((prev) => ({
                ...prev,
                fullName: validateField("fullName", e.target.value),
              }))
            }
            error={errors.fullName}
            required
          />

          <InputField
            label="Business name"
            name="businessName"
            type="text"
            autoComplete="organization"
            placeholder="Shree Precision Components Pvt. Ltd."
            value={businessName}
            onChange={(e) => {
              setBusinessName(e.target.value);
              if (errors.businessName) setErrors((prev) => ({ ...prev, businessName: undefined }));
            }}
            onBlur={(e) =>
              setErrors((prev) => ({
                ...prev,
                businessName: validateField("businessName", e.target.value),
              }))
            }
            error={errors.businessName}
            required
          />

          <InputField
            label="Business email"
            name="email"
            type="email"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="next"
            placeholder="accounts@shreeprecision.in"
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
            autoComplete="new-password"
            hint="At least 8 characters with uppercase, lowercase, and a number."
            placeholder="Create a strong password"
            enablePasswordToggle
            value={password}
            onChange={(e) => {
              const nextPw = e.target.value;
              setPassword(nextPw);
              if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }));
              if (confirmPassword && errors.confirmPassword) {
                setErrors((prev) => ({
                  ...prev,
                  confirmPassword: nextPw === confirmPassword ? undefined : "Passwords do not match.",
                }));
              }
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

          <InputField
            label="Confirm password"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            placeholder="Re-enter your password"
            enablePasswordToggle
            value={confirmPassword}
            onChange={(e) => {
              setConfirmPassword(e.target.value);
              if (errors.confirmPassword) {
                setErrors((prev) => ({ ...prev, confirmPassword: undefined }));
              }
            }}
            onBlur={(e) =>
              setErrors((prev) => ({
                ...prev,
                confirmPassword: validateField("confirmPassword", e.target.value),
              }))
            }
            error={errors.confirmPassword}
            required
          />

          <div className="space-y-1">
            <label className="flex items-start gap-2.5 text-sm text-[#334155] cursor-pointer">
              <input
                type="checkbox"
                name="acceptTerms"
                checked={acceptTerms}
                aria-invalid={errors.acceptTerms ? "true" : undefined}
                aria-describedby={errors.acceptTerms ? "accept-terms-error" : undefined}
                onChange={(e) => {
                  setAcceptTerms(e.target.checked);
                  if (errors.acceptTerms) {
                    setErrors((prev) => ({ ...prev, acceptTerms: undefined }));
                  }
                }}
                className="mt-0.5 h-4.5 w-4.5 shrink-0 rounded border-[#94A3B8] accent-[#2563EB]"
              />
              <span>
                I confirm that I am authorized to register this supplier workspace and accept
                PRAMAAN&apos;s evidence-intelligence terms (no payment guarantees or legal advice).
              </span>
            </label>
            {errors.acceptTerms ? (
              <p id="accept-terms-error" role="alert" className="text-xs font-medium text-[#DC2626]">
                {errors.acceptTerms}
              </p>
            ) : null}
          </div>

          <Button type="submit" variant="primary" size="lg" fullWidth disabled={isSubmitting}>
            {isSubmitting ? "Creating account…" : "Create account"}
          </Button>
        </form>

        <p className="text-center text-sm text-[#64748B]">
          Already have an account?{" "}
          <Link to="/login" className="font-bold text-[#2563EB] hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </AuthSplitLayout>
  );
}
