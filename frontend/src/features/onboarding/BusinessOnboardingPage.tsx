import { Building2, CheckCircle2, LogOut } from "lucide-react";
import { useEffect, useId, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  Badge,
  BrandMark,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  InputField,
} from "@/components/ui";
import { useAuth } from "@/features/auth/AuthContext";
import { ApiRequestError } from "@/lib/api";

const BUSINESS_TYPES = [
  "Proprietorship",
  "Partnership",
  "Limited Liability Partnership (LLP)",
  "Private Limited",
  "Public Limited",
  "One Person Company (OPC)",
];

const INDUSTRIES = [
  "Manufacturing & Engineering",
  "Automotive Components",
  "Textiles & Apparel",
  "Chemicals & Plastics",
  "Electronics & Electricals",
  "Food Processing & Agro",
  "Logistics & Packaging",
  "IT & Professional Services",
  "Wholesale & Trading",
  "Other",
];

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export function BusinessOnboardingPage() {
  const { user, business, saveBusinessProfile, logout } = useAuth();
  const navigate = useNavigate();

  const businessTypeId = useId();
  const industryId = useId();
  const addressId = useId();

  const [businessName, setBusinessName] = useState(business?.business_name ?? "");
  const [businessType, setBusinessType] = useState(business?.business_type ?? "");
  const [industry, setIndustry] = useState(business?.industry ?? "");
  const [gstin, setGstin] = useState(business?.gstin ?? "");
  const [address, setAddress] = useState(business?.address ?? "");
  const [fieldError, setFieldError] = useState<{ businessName?: string; gstin?: string }>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    document.title = "Business Onboarding | PRAMAAN";
  }, []);

  useEffect(() => {
    if (business) {
      setBusinessName(business.business_name);
      setBusinessType(business.business_type ?? "");
      setIndustry(business.industry ?? "");
      setGstin(business.gstin ?? "");
      setAddress(business.address ?? "");
    }
  }, [business]);

  const validate = (): boolean => {
    const nextErrors: { businessName?: string; gstin?: string } = {};
    if (businessName.trim().length < 2) {
      nextErrors.businessName = "Business name must be at least 2 characters.";
    }
    const normalizedGstin = gstin.trim().toUpperCase();
    if (normalizedGstin && !GSTIN_REGEX.test(normalizedGstin)) {
      nextErrors.gstin = "Enter a valid 15-character GSTIN (e.g. 27AABCU9603R1ZM).";
    }
    setFieldError(nextErrors);
    return !nextErrors.businessName && !nextErrors.gstin;
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSaving || !validate()) return;

    setIsSaving(true);
    setServerError(null);
    try {
      await saveBusinessProfile({
        business_name: businessName.trim(),
        business_type: businessType || null,
        industry: industry || null,
        gstin: gstin.trim() ? gstin.trim().toUpperCase() : null,
        address: address.trim() || null,
        onboarding_completed: true,
      });
      navigate("/dashboard", { replace: true });
    } catch (err: unknown) {
      setServerError(
        err instanceof ApiRequestError ? err.message : "Failed to save business details.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleSkip = async () => {
    if (isSaving) return;
    setIsSaving(true);
    setServerError(null);
    try {
      await saveBusinessProfile({ onboarding_completed: true });
      navigate("/dashboard", { replace: true });
    } catch (err: unknown) {
      setServerError(
        err instanceof ApiRequestError ? err.message : "Unable to complete onboarding step.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#F5F7FA] px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <BrandMark theme="dark" />
          <div className="flex items-center gap-3">
            {user ? (
              <span className="text-xs font-semibold text-[#667085]">{user.email}</span>
            ) : null}
            <Button variant="secondary" size="sm" onClick={() => void logout()}>
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign out</span>
            </Button>
          </div>
        </header>

        <Card>
          <CardHeader className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#142B55]/10 text-[#142B55]">
                <Building2 className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h1 className="text-xl font-extrabold tracking-[-0.02em] text-[#17243A]">
                  Complete your MSME business profile
                </h1>
                <CardDescription>
                  Add optional commercial details to help verify invoices and supplier identity in
                  later stages. You can skip optional fields and update them anytime.
                </CardDescription>
              </div>
            </div>
            <Badge tone="teal">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Account Created
            </Badge>
          </CardHeader>

          <CardContent>
            <form onSubmit={(e) => void handleSave(e)} noValidate className="space-y-5">
              {serverError ? (
                <div
                  role="alert"
                  className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm font-medium text-[#991B1B]"
                >
                  {serverError}
                </div>
              ) : null}

              <InputField
                label="Business name"
                name="businessName"
                value={businessName}
                onChange={(e) => {
                  setBusinessName(e.target.value);
                  if (fieldError.businessName) {
                    setFieldError((prev) => ({ ...prev, businessName: undefined }));
                  }
                }}
                error={fieldError.businessName}
                required
              />

              <div className="grid gap-5 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor={businessTypeId} className="text-sm font-semibold text-[#17243A]">
                    Business type <span className="font-normal text-[#667085]">(Optional)</span>
                  </label>
                  <select
                    id={businessTypeId}
                    name="businessType"
                    value={businessType}
                    onChange={(e) => setBusinessType(e.target.value)}
                    className="min-h-11.5 w-full rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] px-3.5 py-2.5 text-sm sm:text-[15px] text-[#17243A] focus:border-[#2563EB] focus:bg-white"
                  >
                    <option value="">Select entity type</option>
                    {BUSINESS_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor={industryId} className="text-sm font-semibold text-[#17243A]">
                    Industry <span className="font-normal text-[#667085]">(Optional)</span>
                  </label>
                  <select
                    id={industryId}
                    name="industry"
                    value={industry}
                    onChange={(e) => setIndustry(e.target.value)}
                    className="min-h-11.5 w-full rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] px-3.5 py-2.5 text-sm sm:text-[15px] text-[#17243A] focus:border-[#2563EB] focus:bg-white"
                  >
                    <option value="">Select industry sector</option>
                    {INDUSTRIES.map((sector) => (
                      <option key={sector} value={sector}>
                        {sector}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <InputField
                label="GSTIN (Optional)"
                name="gstin"
                type="text"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                maxLength={15}
                hint="15-character Goods and Services Tax Identification Number (e.g., 27AABCU9603R1ZM)."
                placeholder="27AABCU9603R1ZM"
                value={gstin}
                onChange={(e) => {
                  setGstin(e.target.value.toUpperCase());
                  if (fieldError.gstin) {
                    setFieldError((prev) => ({ ...prev, gstin: undefined }));
                  }
                }}
                error={fieldError.gstin}
              />

              <div className="flex flex-col gap-1.5">
                <label htmlFor={addressId} className="text-sm font-semibold text-[#17243A]">
                  Registered address <span className="font-normal text-[#667085]">(Optional)</span>
                </label>
                <textarea
                  id={addressId}
                  name="address"
                  rows={3}
                  maxLength={500}
                  placeholder="Plot / Industrial Estate, City, State, PIN"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] px-3.5 py-2.5 text-sm sm:text-[15px] text-[#17243A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:bg-white"
                />
              </div>

              <div className="flex flex-col-reverse gap-3 border-t border-[#F1F5F9] pt-5 sm:flex-row sm:items-center sm:justify-between">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => void handleSkip()}
                  disabled={isSaving}
                >
                  Skip optional fields for now
                </Button>
                <Button type="submit" variant="primary" size="lg" disabled={isSaving}>
                  {isSaving ? "Saving profile…" : "Save & continue to dashboard"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
