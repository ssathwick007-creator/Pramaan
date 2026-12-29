import { useId, useState, type FormEvent } from "react";
import { AlertBanner, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, InputField } from "@/components/ui";
import type {
  EditableTransactionStatus,
  TransactionCreatePayload,
  TransactionUpdatePayload,
} from "@/types/api";

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const TRANSACTION_CODE_REGEX = /^[A-Z0-9][A-Z0-9_-]{2,39}$/;

export interface TransactionFormValues {
  title: string;
  transactionCode: string;
  poNumber: string;
  poDate: string;
  invoiceNumber: string;
  invoiceDate: string;
  buyerName: string;
  buyerGstin: string;
  buyerContact: string;
  claimedAmount: string;
  currency: string;
  paymentDueDate: string;
  paymentTerms: string;
  notes: string;
  status: EditableTransactionStatus;
}

interface FormErrors {
  title?: string;
  transactionCode?: string;
  poNumber?: string;
  poDate?: string;
  invoiceNumber?: string;
  invoiceDate?: string;
  buyerName?: string;
  buyerGstin?: string;
  claimedAmount?: string;
  paymentDueDate?: string;
}

export interface TransactionFormProps {
  mode: "create" | "edit";
  initialValues?: Partial<TransactionFormValues>;
  isSubmitting: boolean;
  serverError: string | null;
  onCancel: () => void;
  onSubmitCreate?: (payload: TransactionCreatePayload) => Promise<void>;
  onSubmitEdit?: (payload: TransactionUpdatePayload) => Promise<void>;
}

const DEFAULT_VALUES: TransactionFormValues = {
  title: "",
  transactionCode: "",
  poNumber: "",
  poDate: "",
  invoiceNumber: "",
  invoiceDate: "",
  buyerName: "",
  buyerGstin: "",
  buyerContact: "",
  claimedAmount: "",
  currency: "INR",
  paymentDueDate: "",
  paymentTerms: "",
  notes: "",
  status: "active",
};

export function TransactionForm({
  mode,
  initialValues,
  isSubmitting,
  serverError,
  onCancel,
  onSubmitCreate,
  onSubmitEdit,
}: TransactionFormProps) {
  const currencyId = useId();
  const statusId = useId();
  const notesId = useId();

  const [values, setValues] = useState<TransactionFormValues>({
    ...DEFAULT_VALUES,
    ...initialValues,
  });
  const [errors, setErrors] = useState<FormErrors>({});

  const updateField = <K extends keyof TransactionFormValues>(
    field: K,
    nextVal: TransactionFormValues[K],
  ) => {
    setValues((prev) => ({ ...prev, [field]: nextVal }));
    if (field in errors) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  };

  const validateAll = (): FormErrors => {
    const next: FormErrors = {};

    if (values.title.trim().length < 2) {
      next.title = "Enter a descriptive transaction title (at least 2 characters).";
    }
    if (mode === "create" && values.transactionCode.trim()) {
      const code = values.transactionCode.trim().toUpperCase();
      if (!TRANSACTION_CODE_REGEX.test(code)) {
        next.transactionCode =
          "Use 3–40 uppercase letters, numbers, hyphens, or underscores (e.g., TXN-2026-0001).";
      }
    }
    if (!values.poNumber.trim()) {
      next.poNumber = "Purchase Order number is required.";
    }
    if (!values.invoiceNumber.trim()) {
      next.invoiceNumber = "Invoice number is required.";
    }
    if (!values.invoiceDate) {
      next.invoiceDate = "Invoice date is required.";
    }
    if (values.poDate && values.invoiceDate && values.invoiceDate < values.poDate) {
      next.invoiceDate = "Invoice date cannot be earlier than the Purchase Order date.";
    }
    if (values.buyerName.trim().length < 2) {
      next.buyerName = "Buyer company name is required (at least 2 characters).";
    }
    const gstin = values.buyerGstin.trim().toUpperCase();
    if (gstin && !GSTIN_REGEX.test(gstin)) {
      next.buyerGstin = "Enter a valid 15-character GSTIN (e.g., 27AABCU9603R1ZM).";
    }

    const amountStr = values.claimedAmount.trim();
    const amountNum = Number(amountStr);
    if (!amountStr || !/^\d+(\.\d{1,2})?$/.test(amountStr) || !Number.isFinite(amountNum) || amountNum <= 0) {
      next.claimedAmount = "Enter a positive monetary amount with up to 2 decimal places.";
    }

    if (values.paymentDueDate && values.invoiceDate && values.paymentDueDate < values.invoiceDate) {
      next.paymentDueDate = "Payment due date cannot be earlier than the invoice date.";
    }

    return next;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;

    const nextErrors = validateAll();
    setErrors(nextErrors);

    const firstInvalidKey = (
      [
        "title",
        "transactionCode",
        "poNumber",
        "invoiceNumber",
        "invoiceDate",
        "buyerName",
        "buyerGstin",
        "claimedAmount",
        "paymentDueDate",
      ] as const
    ).find((key) => Boolean(nextErrors[key]));

    if (firstInvalidKey) {
      event.currentTarget
        .querySelector<HTMLInputElement>(`input[name="${firstInvalidKey}"]`)
        ?.focus();
      return;
    }

    const sharedFields = {
      title: values.title.trim(),
      po_number: values.poNumber.trim(),
      po_date: values.poDate || null,
      invoice_number: values.invoiceNumber.trim(),
      invoice_date: values.invoiceDate,
      buyer_name: values.buyerName.trim(),
      buyer_gstin: values.buyerGstin.trim() ? values.buyerGstin.trim().toUpperCase() : null,
      buyer_contact: values.buyerContact.trim() || null,
      claimed_amount: values.claimedAmount.trim(),
      currency: values.currency,
      payment_due_date: values.paymentDueDate || null,
      payment_terms: values.paymentTerms.trim() || null,
      notes: values.notes.trim() || null,
      status: values.status,
    };

    if (mode === "create" && onSubmitCreate) {
      await onSubmitCreate({
        ...sharedFields,
        transaction_code: values.transactionCode.trim()
          ? values.transactionCode.trim().toUpperCase()
          : null,
      });
      return;
    }

    if (mode === "edit" && onSubmitEdit) {
      await onSubmitEdit(sharedFields);
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-6">
      {serverError ? (
        <AlertBanner
          tone="error"
          title={mode === "create" ? "Unable to create transaction" : "Unable to save changes"}
          description={serverError}
        />
      ) : null}

      {/* Section A: Transaction Information */}
      <Card>
        <CardHeader>
          <CardTitle>A. Transaction Information</CardTitle>
          <CardDescription>
            Core claim case reference, Purchase Order, and Tax Invoice identifiers
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <InputField
              label="Transaction title"
              name="title"
              placeholder="e.g., Q4 Precision Valves & Fittings Supply"
              value={values.title}
              onChange={(e) => updateField("title", e.target.value)}
              error={errors.title}
              required
            />
          </div>

          {mode === "create" ? (
            <div className="sm:col-span-2">
              <InputField
                label="Transaction ID (Optional)"
                name="transactionCode"
                hint="Leave blank to auto-generate (e.g., TXN-2026-0001), or enter a custom reference."
                placeholder="TXN-2026-0001"
                autoCapitalize="characters"
                spellCheck={false}
                value={values.transactionCode}
                onChange={(e) => updateField("transactionCode", e.target.value.toUpperCase())}
                error={errors.transactionCode}
              />
            </div>
          ) : null}

          <InputField
            label="Purchase Order (PO) number"
            name="poNumber"
            placeholder="PO-2026-0842"
            value={values.poNumber}
            onChange={(e) => updateField("poNumber", e.target.value)}
            error={errors.poNumber}
            required
          />

          <InputField
            label="PO date (Optional)"
            name="poDate"
            type="date"
            value={values.poDate}
            onChange={(e) => updateField("poDate", e.target.value)}
            error={errors.poDate}
          />

          <InputField
            label="Invoice number"
            name="invoiceNumber"
            placeholder="INV-2026-104"
            value={values.invoiceNumber}
            onChange={(e) => updateField("invoiceNumber", e.target.value)}
            error={errors.invoiceNumber}
            required
          />

          <InputField
            label="Invoice date"
            name="invoiceDate"
            type="date"
            value={values.invoiceDate}
            onChange={(e) => updateField("invoiceDate", e.target.value)}
            error={errors.invoiceDate}
            required
          />
        </CardContent>
      </Card>

      {/* Section B: Buyer Information */}
      <Card>
        <CardHeader>
          <CardTitle>B. Buyer Information</CardTitle>
          <CardDescription>Counterparty details for cross-document verification</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <InputField
              label="Buyer company name"
              name="buyerName"
              placeholder="Bharat Heavy Components Pvt. Ltd."
              value={values.buyerName}
              onChange={(e) => updateField("buyerName", e.target.value)}
              error={errors.buyerName}
              required
            />
          </div>

          <InputField
            label="Buyer GSTIN (Optional)"
            name="buyerGstin"
            maxLength={15}
            autoCapitalize="characters"
            spellCheck={false}
            hint="15-character GSTIN if applicable."
            placeholder="27AABCB1234F1Z5"
            value={values.buyerGstin}
            onChange={(e) => updateField("buyerGstin", e.target.value.toUpperCase())}
            error={errors.buyerGstin}
          />

          <InputField
            label="Contact information (Optional)"
            name="buyerContact"
            hint="Accounts payable email, contact name, or phone."
            placeholder="ap@buyercompany.in • +91 98200 12345"
            value={values.buyerContact}
            onChange={(e) => updateField("buyerContact", e.target.value)}
          />
        </CardContent>
      </Card>

      {/* Section C: Payment Information */}
      <Card>
        <CardHeader>
          <CardTitle>C. Payment Information</CardTitle>
          <CardDescription>Claimed invoice amount, currency, and settlement terms</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5 sm:grid-cols-2">
          <InputField
            label="Claimed amount"
            name="claimedAmount"
            type="text"
            inputMode="decimal"
            hint="Enter positive numeric value (up to 2 decimals)."
            placeholder="125430.50"
            value={values.claimedAmount}
            onChange={(e) => updateField("claimedAmount", e.target.value)}
            error={errors.claimedAmount}
            required
          />

          <div className="flex flex-col gap-1.5">
            <label htmlFor={currencyId} className="text-sm font-semibold text-[#17243A]">
              Currency <span aria-hidden="true" className="text-[#DC2626]">*</span>
            </label>
            <span className="text-xs text-[#667085]">Defaults to Indian Rupee (INR).</span>
            <select
              id={currencyId}
              name="currency"
              value={values.currency}
              onChange={(e) => updateField("currency", e.target.value)}
              className="min-h-11.5 w-full rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] px-3.5 py-2.5 text-sm sm:text-[15px] text-[#17243A] focus:border-[#2563EB] focus:bg-white"
            >
              <option value="INR">INR (₹) — Indian Rupee</option>
              <option value="USD">USD ($) — US Dollar</option>
              <option value="EUR">EUR (€) — Euro</option>
              <option value="GBP">GBP (£) — British Pound</option>
            </select>
          </div>

          <InputField
            label="Payment due date (Optional)"
            name="paymentDueDate"
            type="date"
            value={values.paymentDueDate}
            onChange={(e) => updateField("paymentDueDate", e.target.value)}
            error={errors.paymentDueDate}
          />

          <InputField
            label="Payment terms (Optional)"
            name="paymentTerms"
            placeholder="e.g., Net 30 days from invoice"
            value={values.paymentTerms}
            onChange={(e) => updateField("paymentTerms", e.target.value)}
          />

          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <label htmlFor={statusId} className="text-sm font-semibold text-[#17243A]">
              Case status
            </label>
            <select
              id={statusId}
              name="status"
              value={values.status}
              onChange={(e) => updateField("status", e.target.value as EditableTransactionStatus)}
              className="min-h-11.5 w-full rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] px-3.5 py-2.5 text-sm sm:text-[15px] text-[#17243A] focus:border-[#2563EB] focus:bg-white sm:max-w-xs"
            >
              <option value="draft">Draft — Preparing details</option>
              <option value="active">Active Claim — Ready for evidence</option>
            </select>
          </div>
        </CardContent>
      </Card>

      {/* Section D: Additional Information */}
      <Card>
        <CardHeader>
          <CardTitle>D. Additional Information</CardTitle>
          <CardDescription>Context, delivery notes, or follow-up background</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={notesId} className="text-sm font-semibold text-[#17243A]">
              Description / notes <span className="font-normal text-[#667085]">(Optional)</span>
            </label>
            <textarea
              id={notesId}
              name="notes"
              rows={4}
              maxLength={2000}
              placeholder="Summarize shipment batches, buyer acceptance remarks, or payment follow-up context..."
              value={values.notes}
              onChange={(e) => updateField("notes", e.target.value)}
              className="w-full rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] px-3.5 py-2.5 text-sm sm:text-[15px] text-[#17243A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:bg-white"
            />
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-end">
        <Button type="button" variant="secondary" onClick={onCancel} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" size="lg" disabled={isSubmitting}>
          {isSubmitting
            ? mode === "create"
              ? "Creating transaction…"
              : "Saving changes…"
            : mode === "create"
              ? "Create Transaction"
              : "Save Changes"}
        </Button>
      </div>
    </form>
  );
}
