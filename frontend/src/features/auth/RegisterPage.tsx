import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Button, InputField } from "@/components/ui";
import { AuthSplitLayout } from "@/features/auth/AuthSplitLayout";

interface RegisterErrors {
  fullName?: string;
  businessName?: string;
  email?: string;
  password?: string;
}

export function RegisterPage() {
  const [fullName, setFullName] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<RegisterErrors>({});
  const [phaseNotice, setPhaseNotice] = useState<string | null>(null);

  useEffect(() => {
    document.title = "Create Account | PRAMAAN";
  }, []);

  const validateField = (field: keyof RegisterErrors, value: string): string | undefined => {
    if (field === "fullName" && !value.trim()) {
      return "Enter your full name.";
    }
    if (field === "businessName" && !value.trim()) {
      return "Enter your MSME legal or trade name.";
    }
    if (field === "email") {
      if (!value.trim()) return "Enter your work email address.";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) {
        return "Enter a valid email address.";
      }
    }
    if (field === "password") {
      if (!value) return "Create a password.";
      if (value.length < 8) return "Use at least 8 characters.";
    }
    return undefined;
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextErrors: RegisterErrors = {
      fullName: validateField("fullName", fullName),
      businessName: validateField("businessName", businessName),
      email: validateField("email", email),
      password: validateField("password", password),
    };
    setErrors(nextErrors);

    if (Object.values(nextErrors).some(Boolean)) {
      setPhaseNotice(null);
      const firstInvalidName = (["fullName", "businessName", "email", "password"] as const).find(
        (field) => Boolean(nextErrors[field]),
      );
      if (firstInvalidName) {
        event.currentTarget
          .querySelector<HTMLInputElement>(`input[name="${firstInvalidName}"]`)
          ?.focus();
      }
      return;
    }

    setPhaseNotice(
      "Phase 1 UI validated. Account registration & business onboarding persistence will be implemented in Phase 2.",
    );
  };

  return (
    <AuthSplitLayout>
      <div className="mx-auto w-full max-w-md space-y-6">
        <div>
          <h1 className="text-2xl font-extrabold tracking-[-0.02em] text-[#0F172A] sm:text-3xl">
            Create your Pramaan account
          </h1>
          <p className="mt-1.5 text-sm text-[#475569]">
            Set up your supplier workspace to organize and verify payment claims.
          </p>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-4" aria-label="Create account">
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
            label="Work email"
            name="email"
            type="email"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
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
            hint="Minimum 8 characters."
            placeholder="Create a strong password"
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

          <Button type="submit" variant="primary" size="lg" fullWidth>
            Create account
          </Button>
        </form>

        <p className="text-center text-sm text-[#475569]">
          Already have an account?{" "}
          <Link to="/login" className="font-bold text-[#2563EB] hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </AuthSplitLayout>
  );
}
