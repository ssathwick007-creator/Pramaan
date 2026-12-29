import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { KeyRound, LogOut, ShieldAlert } from "lucide-react";
import { AlertBanner, BrandMark, Button, InputField } from "@/components/ui";
import { useAuth } from "@/features/auth/AuthContext";
import { ApiRequestError } from "@/lib/api";

export function AdminChangePasswordPage() {
  const { user, changeAdminPassword, adminLogout } = useAuth();
  const navigate = useNavigate();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    document.title = "Rotate Administrator Password | PRAMAAN";
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;

    if (!currentPassword || !newPassword || !confirmPassword) {
      setError("All password fields are required.");
      return;
    }
    if (newPassword.length < 8 || !/[A-Z]/.test(newPassword) || !/[a-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setError("New password must be 8+ characters and include uppercase, lowercase, and numeric characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }
    if (newPassword === currentPassword) {
      setError("Choose a new password that differs from your temporary password.");
      return;
    }

    setError(null);
    setIsSubmitting(true);
    try {
      await changeAdminPassword({
        current_password: currentPassword,
        new_password: newPassword,
        confirm_password: confirmPassword,
      });
      navigate("/admin", { replace: true });
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : "Unable to update administrator password.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col justify-center bg-[#F5F9FE] px-4 py-10">
      <div className="mx-auto w-full max-w-md space-y-6">
        <div className="flex items-center justify-between">
          <BrandMark />
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void adminLogout().then(() => navigate("/admin/login", { replace: true }))}
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Sign Out
          </Button>
        </div>

        <div className="overflow-hidden rounded-2xl border border-[#E2EAF3] bg-white shadow-[0_10px_30px_rgba(37,99,235,0.06)]">
          <div className="border-b border-[#E2EAF3] bg-[#EDF5FC] px-6 py-5">
            <div className="flex items-start gap-3">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#D97706]" aria-hidden="true" />
              <div>
                <h1 className="text-base font-bold text-[#172B4D]">
                  Password Rotation Required
                </h1>
                <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
                  Signed in as <span className="font-semibold text-[#172B4D]">{user?.email}</span> with a temporary bootstrap credential. Set a permanent strong password before accessing administrator controls.
                </p>
              </div>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4 p-6" noValidate>
            {error ? <AlertBanner tone="error" title="Unable to update password" description={error} /> : null}

            <InputField
              id="admin-current-password"
              label="Current temporary password"
              type="password"
              autoComplete="current-password"
              enablePasswordToggle
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
            />

            <InputField
              id="admin-new-password"
              label="New permanent password"
              type="password"
              autoComplete="new-password"
              enablePasswordToggle
              hint="Minimum 8 characters with uppercase, lowercase, and at least one number."
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />

            <InputField
              id="admin-confirm-password"
              label="Confirm new password"
              type="password"
              autoComplete="new-password"
              enablePasswordToggle
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />

            <Button type="submit" fullWidth loading={isSubmitting}>
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              Update Password &amp; Enter Console
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
