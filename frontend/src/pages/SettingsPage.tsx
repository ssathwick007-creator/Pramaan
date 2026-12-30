import { Building2, CheckCircle2, Lock, ShieldCheck, UserCheck } from "lucide-react";
import { useEffect, useId, useState, type FormEvent } from "react";
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  InputField,
} from "@/components/ui";
import {
  BUSINESS_TYPES,
  INDUSTRIES,
  validateBusinessProfileFields,
} from "@/features/business/businessMeta";
import { useAuth } from "@/features/auth/AuthContext";
import { ApiRequestError } from "@/lib/api";

export function SettingsPage() {
  const { user, business, membershipRole, saveBusinessProfile } = useAuth();
  const canWrite = membershipRole === "owner" || membershipRole === "admin";

  const typeFieldId = useId();
  const industryFieldId = useId();
  const addressFieldId = useId();

  const [businessName, setBusinessName] = useState(business?.business_name ?? "");
  const [businessType, setBusinessType] = useState(business?.business_type ?? "");
  const [industry, setIndustry] = useState(business?.industry ?? "");
  const [gstin, setGstin] = useState(business?.gstin ?? "");
  const [address, setAddress] = useState(business?.address ?? "");
  const [fieldErrors, setFieldErrors] = useState<{ businessName?: string; gstin?: string }>({});
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const validate = (): boolean => {
    const next = validateBusinessProfileFields({ businessName, gstin });
    setFieldErrors(next);
    return !next.businessName && !next.gstin;
  };

  useEffect(() => {
    if (business) {
      setBusinessName(business.business_name);
      setBusinessType(business.business_type ?? "");
      setIndustry(business.industry ?? "");
      setGstin(business.gstin ?? "");
      setAddress(business.address ?? "");
    }
  }, [
    business?.id,
    business?.business_name,
    business?.business_type,
    business?.industry,
    business?.gstin,
    business?.address,
  ]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canWrite || saving || !validate()) return;

    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      await saveBusinessProfile({
        business_name: businessName.trim(),
        business_type: businessType || null,
        industry: industry || null,
        gstin: gstin.trim() ? gstin.trim().toUpperCase() : null,
        address: address.trim() || null,
        onboarding_completed: true,
      });
      setNotice("Business profile settings saved and applied to counterparty verification checks.");
    } catch (err) {
      setError(
        err instanceof ApiRequestError ? err.message : "Unable to save workspace settings.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-[#E2EAF3] bg-white p-5 sm:p-6 shadow-[0_1px_3px_rgba(23,43,77,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg sm:text-xl font-extrabold tracking-[-0.02em] text-[#172B4D]">
              Business &amp; Security Settings
            </h2>
            <p className="text-xs sm:text-sm text-[#64748B]">
              Manage registered supplier details used in GSTIN identity verification and review active
              session safeguards.
            </p>
          </div>
          {membershipRole ? (
            <Badge tone="teal">Role: {membershipRole.toUpperCase()}</Badge>
          ) : null}
        </div>
      </div>

      <div aria-live="polite">
        {notice ? <AlertBanner tone="success" title={notice} /> : null}
        {error ? <AlertBanner tone="error" title={error} /> : null}
      </div>

      {!canWrite ? (
        <AlertBanner
          tone="info"
          title="Read-only member permissions"
          description="Only business owners or admins can modify registered business profile and GSTIN settings."
        />
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Building2 className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
              <span>Supplier Business Profile</span>
            </CardTitle>
            <CardDescription>
              Saved supplier name and GSTIN are referenced during cross-document verification and
              Evidence Readiness Dossier exports.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <InputField
                label="Business Legal / Trade Name"
                value={businessName}
                onChange={(e) => {
                  setBusinessName(e.target.value);
                  if (fieldErrors.businessName) {
                    setFieldErrors((prev) => ({ ...prev, businessName: undefined }));
                  }
                }}
                error={fieldErrors.businessName}
                disabled={!canWrite || saving}
                required
              />

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor={typeFieldId}
                    className="block text-xs font-bold uppercase tracking-wider text-[#475569]"
                  >
                    Entity Type
                  </label>
                  <select
                    id={typeFieldId}
                    value={businessType}
                    onChange={(e) => setBusinessType(e.target.value)}
                    disabled={!canWrite || saving}
                    className="h-11.5 w-full rounded-xl border border-[#E2EAF3] bg-[#F5F9FE] px-3 text-sm font-medium text-[#172B4D] transition-colors focus:border-[#2563EB] focus:bg-white disabled:opacity-60"
                  >
                    <option value="">Select entity type</option>
                    {BUSINESS_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor={industryFieldId}
                    className="block text-xs font-bold uppercase tracking-wider text-[#475569]"
                  >
                    Industry Sector
                  </label>
                  <select
                    id={industryFieldId}
                    value={industry}
                    onChange={(e) => setIndustry(e.target.value)}
                    disabled={!canWrite || saving}
                    className="h-11.5 w-full rounded-xl border border-[#E2EAF3] bg-[#F5F9FE] px-3 text-sm font-medium text-[#172B4D] transition-colors focus:border-[#2563EB] focus:bg-white disabled:opacity-60"
                  >
                    <option value="">Select industry</option>
                    {INDUSTRIES.map((ind) => (
                      <option key={ind} value={ind}>
                        {ind}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <InputField
                label="Supplier GSTIN (Optional)"
                value={gstin}
                onChange={(e) => {
                  setGstin(e.target.value.toUpperCase());
                  if (fieldErrors.gstin) {
                    setFieldErrors((prev) => ({ ...prev, gstin: undefined }));
                  }
                }}
                placeholder="27AABCU9603R1ZM"
                error={fieldErrors.gstin}
                disabled={!canWrite || saving}
                maxLength={15}
              />

              <div className="space-y-1.5">
                <label
                  htmlFor={addressFieldId}
                  className="block text-xs font-bold uppercase tracking-wider text-[#475569]"
                >
                  Registered Address (Optional)
                </label>
                <textarea
                  id={addressFieldId}
                  rows={3}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  disabled={!canWrite || saving}
                  placeholder="Plot / Industrial Estate, City, State, PIN"
                  className="w-full rounded-xl border border-[#E2EAF3] bg-[#F5F9FE] p-3 text-sm text-[#172B4D] placeholder:text-[#94A3B8] transition-colors focus:border-[#2563EB] focus:bg-white disabled:opacity-60"
                />
              </div>

              {canWrite ? (
                <div className="flex justify-end pt-2">
                  <Button type="submit" disabled={saving}>
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    <span>{saving ? "Saving…" : "Save Business Settings"}</span>
                  </Button>
                </div>
              ) : null}
            </form>
          </CardContent>
        </Card>

        <div className="space-y-6 lg:col-span-5">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <UserCheck className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
                <span>Authenticated Account</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="flex items-center justify-between border-b border-[#E2EAF3] pb-2.5">
                <span className="font-semibold text-[#64748B]">Account Name</span>
                <span className="font-bold text-[#172B4D]">{user?.full_name ?? "—"}</span>
              </div>
              <div className="flex items-center justify-between border-b border-[#E2EAF3] pb-2.5">
                <span className="font-semibold text-[#64748B]">Email</span>
                <span className="font-mono font-semibold text-[#172B4D]">{user?.email ?? "—"}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#64748B]">Workspace Role</span>
                <Badge tone="teal">{(membershipRole ?? "member").toUpperCase()}</Badge>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="h-4 w-4 text-[#0F9F9A]" aria-hidden="true" />
                <span>Platform Security &amp; Governance</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs text-[#475569]">
              <div className="flex items-start gap-2">
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2563EB]" aria-hidden="true" />
                <span>
                  Workspace access is protected by{" "}
                  <strong className="text-[#172B4D]">encrypted session cookies</strong>, strict
                  password protection, and cross-site request validation on every change.
                </span>
              </div>
              <div className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F9F9A]" aria-hidden="true" />
                <span>
                  Automated cross-document rules separate confirmed discrepancies from uncertain
                  extractions and never modify verified records without human review.
                </span>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
