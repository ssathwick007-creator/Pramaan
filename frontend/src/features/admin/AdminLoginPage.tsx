import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { LockKeyhole, ShieldCheck } from "lucide-react";
import { AlertBanner, BrandMark, Button, InputField } from "@/components/ui";
import { useAuth } from "@/features/auth/AuthContext";
import { ApiRequestError } from "@/lib/api";

export function AdminLoginPage() {
  const { adminLogin } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    document.title = "Platform Admin Sign In | PRAMAAN";
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError("Enter both administrator email and password.");
      return;
    }

    setError(null);
    setIsSubmitting(true);
    try {
      const session = await adminLogin({
        email: trimmedEmail,
        password,
        remember_me: rememberMe,
      });
      if (session.must_change_password) {
        navigate("/admin/change-password", { replace: true });
      } else {
        navigate("/admin", { replace: true });
      }
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError(err.message);
      } else {
        setError("Unable to complete administrator sign in.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col justify-between bg-[#F5F9FE] px-4 py-8 sm:px-6">
      <div className="mx-auto flex w-full max-w-md items-center justify-between">
        <BrandMark />
        <Link
          to="/login"
          className="text-xs font-semibold text-[#64748B] hover:text-[#2563EB] transition-colors"
        >
          Supplier Sign In →
        </Link>
      </div>

      <main className="mx-auto my-8 w-full max-w-md">
        <div className="overflow-hidden rounded-2xl border border-[#E2EAF3] bg-white shadow-[0_10px_30px_rgba(37,99,235,0.06)]">
          <div className="border-b border-[#E2EAF3] bg-[#EDF5FC] px-6 py-6 text-[#172B4D]">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#DBEAFE] bg-white px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#2563EB]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
              Restricted Access · Super Admin
            </div>
            <h1 className="mt-3 text-xl font-bold tracking-tight text-[#172B4D]">
              Platform Administration Console
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
              Authorized operations access for workspace governance, system health, and audit trails.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4 p-6" autoComplete="off" noValidate>
            {error ? <AlertBanner tone="error" title="Sign-in denied" description={error} /> : null}

            <InputField
              id="admin-email"
              name="admin_email"
              label="Administrator email"
              type="email"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="next"
              placeholder="admin@pramaan.in"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />

            <InputField
              id="admin-password"
              name="admin_password"
              label="Password"
              type="password"
              autoComplete="new-password"
              enterKeyHint="done"
              enablePasswordToggle
              placeholder="Enter administrator password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />

            <div className="flex items-center justify-between pt-1">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#64748B]">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="h-4 w-4 rounded border-[#CBD5E1] text-[#2563EB] focus:ring-[#2563EB]"
                />
                Keep session active for 14 days
              </label>
            </div>

            <Button type="submit" fullWidth loading={isSubmitting} className="mt-2">
              <LockKeyhole className="h-4 w-4" aria-hidden="true" />
              Sign In to Admin Console
            </Button>
          </form>
        </div>

        <p className="mt-5 text-center text-xs text-[#64748B]">
          All sign-in attempts and administrative actions are recorded in the platform audit log.
        </p>
      </main>

      <footer className="mx-auto w-full max-w-md text-center text-[11px] text-[#64748B]">
        PRAMAAN Payment Evidence Intelligence · Platform Security Boundary
      </footer>
    </div>
  );
}
